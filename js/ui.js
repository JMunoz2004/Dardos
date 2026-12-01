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
    foot = `<div class="foot"><span>${showWhen && m.scheduled_utc ? esc(when(m.scheduled_utc).replace(' (hora de España)', '')) : 'Sin predicción'}</span><span>No hay datos</span></div>`;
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
export function marketsBlock(ctx, pred, aId, bId, oddsEntry = {}) {
  const names = { a: pname(ctx, aId), b: pname(ctx, bId) };
  const rows = marketRows(pred, names, oddsEntry, ctx.cfg);
  const groups = new Map();
  for (const r of rows) {
    const key = r.market.startsWith('180s de') ? '180s por jugador' : r.market.startsWith('Media de') ? 'Media de cada jugador' : r.market;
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
    '180s del partido': `<p class="muted" style="font-size:.82rem;margin:0 0 .3rem">Esperados: ${fmt(pred.s180.total.mean)} (${esc(names.a)} ${fmt(pred.s180.a.mean)}, ${esc(names.b)} ${fmt(pred.s180.b.mean)}).</p>`,
    'Total de legs': `<p class="muted" style="font-size:.82rem;margin:0 0 .3rem">Legs esperados: ${fmt(pred.total_legs.mean)}.</p>`,
  };
  return `<div class="markets">${[...groups.entries()].map(([t, l]) => block(t, l, notes[t] || '')).join('')}</div>`;
}

export function setActiveTab(hash) {
  const base = '#/' + (hash.split('/')[1] || '');
  document.querySelectorAll('nav.tabs a').forEach((a) => {
    const href = a.getAttribute('href');
    const on = href === base || (base === '#/jugador' && href === '#/jugadores') || (base === '#/partido' && href === '#/cuadro');
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}
