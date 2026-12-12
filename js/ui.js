// Utilidades de interfaz y componentes compartidos.
import { marketRows } from './markets.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const pct = (p, d = 0) => (p == null || isNaN(p) ? '—' : `${(100 * p).toFixed(p > 0 && p < 0.01 && d === 0 ? 1 : d)}%`);
export const odds = (o) => (o == null || !isFinite(o) ? '—' : o >= 100 ? o.toFixed(0) : o >= 10 ? o.toFixed(1) : o.toFixed(2));
export const fmt = (x, d = 1) => (x == null || isNaN(x) ? '—' : Number(x).toFixed(d));
export const signed = (x, d = 1) => (x == null ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)}`);

const FLAGS = {
  ENG: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', SCO: '🏴󠁧󠁢󠁳󠁣󠁴󠁿', WAL: '🏴󠁧󠁢󠁷󠁬󠁳󠁿', NIR: '🇬🇧', IRL: '🇮🇪', NED: '🇳🇱', GER: '🇩🇪', BEL: '🇧🇪', AUT: '🇦🇹',
  POL: '🇵🇱', CZE: '🇨🇿', ESP: '🇪🇸', POR: '🇵🇹', SWE: '🇸🇪', LAT: '🇱🇻', LTU: '🇱🇹', HUN: '🇭🇺', USA: '🇺🇸',
  CAN: '🇨🇦', AUS: '🇦🇺', NZL: '🇳🇿', JPN: '🇯🇵', CHN: '🇨🇳', HKG: '🇭🇰', PHI: '🇵🇭', IND: '🇮🇳', KEN: '🇰🇪', RSA: '🇿🇦',
};
export const flag = (c) => (c && FLAGS[c] ? `<span aria-label="${esc(c)}" title="${esc(c)}">${FLAGS[c]}</span>` : '');

export const ring = (pa, cls = '') =>
  `<div class="ring ${cls}" role="img" aria-label="${pct(pa)} frente a ${pct(1 - pa)}"><i class="a" style="width:${(100 * pa).toFixed(1)}%"></i><i class="b" style="width:${(100 * (1 - pa)).toFixed(1)}%"></i></div>`;

export const playerLink = (ctx, id, { seed = true } = {}) => {
  const p = ctx.byId[id];
  if (!p) return esc(id || 'Por decidir');
  return `${seed && p.seed ? `<span class="seed">(${p.seed})</span>` : ''}<a href="#/jugador/${esc(id)}">${esc(p.name)}</a>`;
};
export const pname = (ctx, id) => ctx.byId[id]?.name || id || 'Por decidir';

const MADRID = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const MADRID_DAY = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long' });
export const when = (iso) => (iso ? MADRID.format(new Date(iso)) + ' (hora de España)' : 'Horario por confirmar');
export const dayLabel = (iso) => MADRID_DAY.format(new Date(iso));
export const madridDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(d);

/** Tabla ordenable: cols = [{key, label, fmt?, cls?, sortVal?}], rows = objetos. */
export function sortableTable(el, cols, rows, { onRow, rowClass, initial } = {}) {
  let sortKey = initial?.key ?? null, dir = initial?.dir ?? -1;
  const draw = () => {
    const data = [...rows];
    if (sortKey) {
      const c = cols.find((x) => x.key === sortKey);
      const val = c.sortVal || ((r) => r[sortKey]);
      data.sort((a, b) => {
        const va = val(a), vb = val(b);
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        return (typeof va === 'string' ? va.localeCompare(vb, 'es') : va - vb) * dir;
      });
    }
    el.innerHTML = `<div class="table-wrap"><table><thead><tr>${cols.map((c) =>
      `<th data-sort="${c.key}" class="${c.cls || ''}" ${c.key === sortKey ? `aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''} scope="col" title="${esc(c.title || '')}">${c.label}</th>`).join('')}</tr></thead>
      <tbody>${data.map((r) => `<tr ${onRow ? `data-href="${esc(onRow(r))}" tabindex="0"` : ''} class="${rowClass ? rowClass(r) : ''}">${cols.map((c) =>
        `<td class="${c.cls || ''}">${c.fmt ? c.fmt(r) : esc(r[c.key] ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="muted" style="font-size:.85rem">${data.length} filas. Pulsa una cabecera para ordenar.</p>`;
    el.querySelectorAll('th[data-sort]').forEach((th) => th.addEventListener('click', () => {
      const k = th.dataset.sort;
      dir = k === sortKey ? -dir : (typeof rows[0]?.[k] === 'string' ? 1 : -1);
      sortKey = k;
      draw();
    }));
    el.querySelectorAll('tr[data-href]').forEach((tr) => {
      const go = (e) => { if (e.target.closest('a')) return; location.hash = tr.dataset.href; };
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(e); });
    });
  };
  draw();
  return { update(newRows) { rows = newRows; draw(); } };
}

/** Tarjeta compacta de partido (pendiente o jugado). */
export function matchCard(ctx, m, { showWhen = true } = {}) {
  const res = m.result;
  const pred = ctx.matchPred(m.id, { liveIfMissing: false });
  const rows = (side) => {
    const id = m[side];
    const p = ctx.byId[id];
    let v = '';
    let cls = '';
    if (res && m.winner) {
      v = res.score[side === 'a' ? 0 : 1];
      cls = m.winner === id ? 'won' : 'lost';
    } else if (pred) v = pct(pred.winner[side]);
    else if (id && ctx.noData(id)) v = '<span class="tag warn">sin datos</span>';
    const label = id ? `${p?.seed ? `<span class="seed">(${p.seed})</span>` : ''}${esc(pname(ctx, id))}` : candidates(ctx, m, side);
    return `<div class="row ${cls}"><span class="n">${flag(p?.country)} ${label}</span><span class="v ${side === 'a' ? 'pa' : 'pb'}">${v}</span></div>`;
  };
  let foot = '';
  if (res && m.winner) {
    const s = res.stats || {};
    const bits = [];
    if (s.a?.avg || s.b?.avg) bits.push(`Medias ${fmt(s.a?.avg, 2)} / ${fmt(s.b?.avg, 2)}`);
    if (s.a?.s180 != null || s.b?.s180 != null) bits.push(`180s ${s.a?.s180 ?? '—'} / ${s.b?.s180 ?? '—'}`);
    if (s.a?.highest_co || s.b?.highest_co) bits.push(`Cierre máx. ${Math.max(s.a?.highest_co || 0, s.b?.highest_co || 0)}`);
    foot = `<div class="foot"><span>${bits.join('. ') || 'Jugado'}</span><span class="tag played">Final</span></div>`;
  } else if (m.a && m.b && !pred) {
    foot = `<div class="foot"><span>${showWhen && m.scheduled_utc ? esc(when(m.scheduled_utc).replace(' (hora de España)', '')) : 'Sin predicción'}</span><span></span></div>`;
  } else if (pred) {
    const top = Object.entries(pred.correct_score).sort((x, y) => y[1] - x[1])[0];
    const val = ctx.valueCount(m.id);
    foot = `<div class="foot"><span>${showWhen ? esc(m.scheduled_utc ? when(m.scheduled_utc).replace(' (hora de España)', '') : 'Horario por confirmar') : `Más probable ${top[0]}`}</span>${val ? `<span class="tag value">${val} con valor</span>` : `<span>${odds(1 / pred.winner.a)} / ${odds(1 / pred.winner.b)}</span>`}</div>`;
  }
  return `<a class="match" href="#/partido/${esc(m.id)}">${rows('a')}${pred && !(res && m.winner) ? ring(pred.winner.a) : ''}${rows('b')}${foot}</a>`;
}

/** Candidatos a ocupar un hueco del cuadro todavía no decidido. */
export function candidates(ctx, m, side) {
  const occ = ctx.tournament()?.matches?.[m.id];
  if (!occ || !m.from) return 'Por decidir';
  const sub = ctx.subtree(m.from[side === 'a' ? 0 : 1]);
  const list = Object.entries(occ).filter(([id]) => sub.has(id)).slice(0, 3);
  return `<span class="slot-cands">${list.map(([id, p]) => `${esc(pname(ctx, id))} ${ctx.noData(id) ? '(sin datos)' : pct(p)}`).join(', ') || 'Por decidir'}</span>`;
}

/** Bloque completo de mercados de un partido. */
export function marketsBlock(ctx, pred, aId, bId, oddsEntry = {}, only = null) {
  const names = { a: pname(ctx, aId), b: pname(ctx, bId) };
  const rows = marketRows(pred, names, oddsEntry, ctx.cfg, only);
  const groups = new Map();
  for (const r of rows) {
    // cada mercado en su tabla: 180s del partido, 180s de A, 180s de B y quién hace más van por separado
    const key = !only && r.market.startsWith('Media de') ? 'Media de cada jugador' : r.market;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const hasOdds = rows.some((r) => r.odds);
  const block = (title, list, note = '') => `<section class="mkt"><h3>${esc(title)}</h3>${note}
    <table><thead><tr><th class="l">Selección</th><th>Prob.</th><th></th><th>Justa</th>${hasOdds ? '<th>Cuota</th><th>VE</th>' : ''}</tr></thead><tbody>
    ${list.map((r) => `<tr class="${r.value ? 'value-row' : ''}"><td class="l">${esc(r.selection)}${r.value ? ' <span class="tag value">valor</span>' : ''}</td>
      <td class="num">${pct(r.p, r.p < 0.1 ? 1 : 0)}</td><td><div class="bar"><i style="width:${(100 * r.p).toFixed(1)}%"></i></div></td>
      <td>${odds(r.fair)}</td>${hasOdds ? `<td>${r.odds ? odds(r.odds) : ''}</td><td class="${r.ev > 0 ? 'ev-pos' : 'ev-neg'}">${r.ev != null ? signed(100 * r.ev, 0) + '%' : ''}</td>` : ''}</tr>`).join('')}
    </tbody></table></section>`;
  const notes = {
    '180s del partido': `<p class="muted" style="font-size:.82rem;margin:0 0 .3rem">Esperados entre los dos: ${fmt(pred.s180.total.mean)}.</p>`,
    [`180s de ${names.a}`]: `<p class="muted" style="font-size:.82rem;margin:0 0 .3rem">Esperados: ${fmt(pred.s180.a.mean)}.</p>`,
    [`180s de ${names.b}`]: `<p class="muted" style="font-size:.82rem;margin:0 0 .3rem">Esperados: ${fmt(pred.s180.b.mean)}.</p>`,
    'Total de legs': `<p class="muted" style="font-size:.82rem;margin:0 0 .3rem">Legs esperados: ${fmt(pred.total_legs.mean)}.</p>`,
  };
  return `<div class="markets">${[...groups.entries()].map(([t, l]) => block(t, l, notes[t] || '')).join('')}</div>`;
}

export function setActiveTab(hash) {
  const base = '#/' + (hash.split('/')[1] || '');
  document.querySelectorAll('nav.tabs a, nav.dock a').forEach((a) => {
    const href = a.getAttribute('href');
    const on = href === base || (base === '#/jugador' && href === '#/jugadores') || (base === '#/partido' && href === '#/cuadro');
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

// ---------------------------------------------------------------------------
// Diana-medidor: el anillo de dobles muestra la probabilidad (verde = A, rojo = B)
// ---------------------------------------------------------------------------
const BOARD_NUMS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
export function boardGauge(pa, { favName = '', label = '' } = {}) {
  const C = 2 * Math.PI * 88;
  const polar = (r, deg) => [100 + r * Math.cos((deg - 90) * Math.PI / 180), 100 + r * Math.sin((deg - 90) * Math.PI / 180)];
  const wedge = (r1, r2, a0, a1) => {
    const [x1, y1] = polar(r2, a0), [x2, y2] = polar(r2, a1), [x3, y3] = polar(r1, a1), [x4, y4] = polar(r1, a0);
    return `M${x1.toFixed(2)},${y1.toFixed(2)} A${r2},${r2} 0 0 1 ${x2.toFixed(2)},${y2.toFixed(2)} L${x3.toFixed(2)},${y3.toFixed(2)} A${r1},${r1} 0 0 0 ${x4.toFixed(2)},${y4.toFixed(2)}Z`;
  };
  let segs = '', treble = '', wires = '', nums = '';
  for (let k = 0; k < 20; k++) {
    const a0 = k * 18 - 9, a1 = a0 + 18;
    segs += `<path d="${wedge(44, 82, a0, a1)}" fill="${k % 2 ? '#e9dfc6' : '#1a1a1a'}"/>`;
    treble += `<path d="${wedge(60, 66, a0, a1)}" fill="${k % 2 ? '#1d7048' : '#b73328'}"/>`;
    const [x1, y1] = polar(44, a0), [x2, y2] = polar(92, a0);
    wires += `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}"/>`;
    const [nx, ny] = polar(96.5, k * 18);
    nums += `<text x="${nx.toFixed(1)}" y="${ny.toFixed(1)}">${BOARD_NUMS[k]}</text>`;
  }
  const favA = pa >= 0.5;
  const big = Math.round(100 * Math.max(pa, 1 - pa));
  return `<svg class="gauge" viewBox="-4 -4 208 208" role="img" aria-label="${esc(label || `${pct(pa)} frente a ${pct(1 - pa)}`)}">
    <circle cx="100" cy="100" r="103" fill="#0c0f0d"/>
    <g opacity=".9">${segs}${treble}</g>
    <circle cx="100" cy="100" r="88" fill="none" stroke="#c23a2e" stroke-width="9"/>
    <circle class="seg" cx="100" cy="100" r="88" fill="none" stroke="#2f9a66" stroke-width="9"
      stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${(C * (1 - pa)).toFixed(2)}" transform="rotate(-90 100 100)"
      style="--from:${C.toFixed(2)}"/>
    <g stroke="#c9c9bf" stroke-width=".7" opacity=".75">${wires}<circle cx="100" cy="100" r="92.5" fill="none"/><circle cx="100" cy="100" r="83.5" fill="none"/><circle cx="100" cy="100" r="66" fill="none"/><circle cx="100" cy="100" r="60" fill="none"/></g>
    <g font-family="Barlow Condensed, sans-serif" font-weight="700" font-size="7.5" fill="#e8e4d8" text-anchor="middle" dominant-baseline="central">${nums}</g>
    <circle cx="100" cy="100" r="43" fill="#0f1512" stroke="#c9c9bf" stroke-width=".7"/>
    <text x="100" y="${favName ? 96 : 101}" text-anchor="middle" dominant-baseline="central" font-family="Barlow Condensed, sans-serif" font-weight="800" font-size="34" fill="${favA ? '#56c48f' : '#f07468'}">${big}%</text>
    ${favName ? `<text x="100" y="122" text-anchor="middle" font-family="Barlow, sans-serif" font-weight="600" font-size="8.5" fill="#a7b4ac">${esc(favName)}</text>` : ''}
  </svg>`;
}

/** Iniciales para el avatar de un jugador. */
export const initials = (name = '') => name.split(/\s+/).filter(Boolean).map((w) => w[0]).filter((c) => /[A-ZÀ-Ý]/.test(c)).slice(0, 2).join('') || '·';

// ---------------------------------------------------------------------------
// Visuales compartidos
// ---------------------------------------------------------------------------
/** Paleta para gráficas, leída de las variables CSS (respeta el modo oscuro). */
export function chartTheme() {
  const css = getComputedStyle(document.documentElement);
  const v = (k) => css.getPropertyValue(k).trim();
  return {
    ink: v('--ink'), muted: v('--muted'), line: v('--line'), green: v('--green'), red: v('--red'), brass: v('--brass'),
    series: [v('--green'), v('--red'), v('--brass'), '#4f7cac', '#8a63b8', '#2a9d8f', '#c97b3a', '#7a8c3c'],
  };
}

/** Comparativa en espejo A | B. rows: [{label, a, b, d, better}] (better = 1 más es mejor, −1 menos es mejor). */
export function butterfly(rows) {
  const body = rows.filter((r) => r.a != null || r.b != null).map((r) => {
    const max = r.max ?? Math.max(Math.abs(r.a ?? 0), Math.abs(r.b ?? 0), 1e-9);
    const min = r.min ?? 0;
    const w = (x) => (x == null ? 0 : Math.max(3, 100 * (x - min) / ((max - min) || 1)));
    const winA = r.a != null && r.b != null && (r.a - r.b) * (r.better ?? 1) > 0;
    const winB = r.a != null && r.b != null && (r.b - r.a) * (r.better ?? 1) > 0;
    const f = r.fmt || ((x) => fmt(x, r.d ?? 1));
    return `<div class="bf-row">
      <span class="bf-v ${winA ? 'win pa' : ''}">${r.a == null ? '—' : f(r.a)}</span>
      <span class="bf-bar a"><i style="width:${w(r.a).toFixed(1)}%"></i></span>
      <span class="bf-l">${esc(r.label)}</span>
      <span class="bf-bar b"><i style="width:${w(r.b).toFixed(1)}%"></i></span>
      <span class="bf-v ${winB ? 'win pb' : ''}">${r.b == null ? '—' : f(r.b)}</span></div>`;
  }).join('');
  return `<div class="butterfly">${body}</div>`;
}

/** Barras verticales: items [{label, p, side}] (side 'a' verde, 'b' rojo, otro neutro). */
export function columnBars(items, { highlightMax = true } = {}) {
  const max = Math.max(...items.map((i) => i.p), 1e-9);
  const top = Math.max(...items.map((i) => i.p));
  return `<div class="cols" style="--n:${items.length}">${items.map((i) => `
    <div class="col-item ${i.side || ''} ${highlightMax && i.p === top ? 'top' : ''}" title="${esc(i.title || i.label)}: ${pct(i.p, 1)}">
      <span class="col-v">${pct(i.p, i.p < 0.1 ? 1 : 0)}</span>
      <span class="col-bar"><i style="height:${(100 * i.p / max).toFixed(1)}%"></i></span>
      <span class="col-l">${esc(i.label)}</span></div>`).join('')}</div>`;
}

/** Percentil (0-100) de x dentro de una lista. */
export function percentile(list, x) {
  const v = list.filter((y) => y != null);
  if (x == null || !v.length) return null;
  return Math.round(100 * v.filter((y) => y < x).length / v.length);
}
