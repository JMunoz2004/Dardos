import { esc, pct, odds, fmt, ring, flag, sortableTable, pname } from '../ui.js';

export default function round1(el, ctx) {
  const ms = Object.values(ctx.bracket).filter((m) => m.round === 'R1').sort((x, y) => x.id.localeCompare(y.id));
  const rows = ms.map((m) => {
    const p = ctx.matchPred(m.id);
    if (!p) {
      return { id: m.id, n: +m.id.slice(3), quarter: m.quarter, a: m.a, b: m.b, an: pname(ctx, m.a), bn: pname(ctx, m.b),
        nodata: true, played: !!m.winner, score: m.result?.score, value: 0, fav: null };
    }
    const top = Object.entries(p.correct_score).sort((x, y) => y[1] - x[1])[0];
    const sets = p.total_sets.find((x) => x.line === 3.5);
    const fav = p.winner.a >= p.winner.b ? 'a' : 'b';
    return {
      id: m.id, n: +m.id.slice(3), quarter: m.quarter, a: m.a, b: m.b,
      an: pname(ctx, m.a), bn: pname(ctx, m.b), seed: ctx.byId[m.a]?.seed ?? 99,
      pa: p.winner.a, pb: p.winner.b, fa: 1 / p.winner.a, fb: 1 / p.winner.b,
      fav: Math.max(p.winner.a, p.winner.b), favSide: fav,
      top: top[0], topP: top[1], over35: sets?.over, s180: p.s180.total.mean, co170: p.co_170.any,
      nine: p.nine_darter, legs: p.total_legs.mean,
      played: !!m.winner, score: m.result?.score, value: ctx.valueCount(m.id),
      when: m.scheduled_utc || '',
    };
  });
  const cols = [
    { key: 'n', label: '#', fmt: (r) => r.n },
    { key: 'an', label: 'Jugador A', cls: 'l', fmt: (r) => `${ctx.byId[r.a]?.seed ? `<span class="seed">(${ctx.byId[r.a].seed})</span>` : ''}${flag(ctx.byId[r.a]?.country)} <a href="#/jugador/${esc(r.a)}">${esc(r.an)}</a>` },
    { key: 'pa', label: '% A', fmt: (r) => (r.nodata ? '<span class="tag warn">sin datos</span>' : `<span class="pa num">${pct(r.pa)}</span>`) },
    { key: 'ring', label: '', sortVal: (r) => r.pa, fmt: (r) => (r.nodata ? '' : ring(r.pa)) },
    { key: 'pb', label: '% B', fmt: (r) => (r.nodata ? '—' : `<span class="pb num">${pct(r.pb)}</span>`) },
    { key: 'bn', label: 'Jugador B', cls: 'l', fmt: (r) => `${flag(ctx.byId[r.b]?.country)} <a href="#/jugador/${esc(r.b)}">${esc(r.bn)}</a>` },
    { key: 'fa', label: 'Justa A', fmt: (r) => (r.nodata ? '—' : odds(r.fa)) },
    { key: 'fb', label: 'Justa B', fmt: (r) => (r.nodata ? '—' : odds(r.fb)) },
    { key: 'top', label: 'Más probable', sortVal: (r) => r.topP, fmt: (r) => (r.nodata ? '—' : `${r.top} <small>${pct(r.topP)}</small>`) },
    { key: 'over35', label: 'Más de 3,5 sets', fmt: (r) => pct(r.over35) },
    { key: 'legs', label: 'Legs', fmt: (r) => (r.nodata ? '—' : fmt(r.legs)) },
    { key: 's180', label: '180s', fmt: (r) => (r.nodata ? '—' : fmt(r.s180)) },
    { key: 'co170', label: '170', fmt: (r) => (r.nodata ? '—' : pct(r.co170, 1)) },
    { key: 'nine', label: '9 dardos', fmt: (r) => (r.nodata ? '—' : pct(r.nine, 1)) },
    { key: 'played', label: 'Estado', fmt: (r) => (r.played ? `<span class="tag played">${r.score.join('-')}</span>` : r.value ? `<span class="tag value">${r.value} con valor</span>` : '') },
  ];
  el.innerHTML = `<h1>Primera ronda</h1>
    <p class="lede">Los 64 partidos del sorteo, todos al mejor de 5 sets. Ordena por cualquier columna y pulsa una fila para ver todos los mercados del partido.</p>
    <div class="controls">
      <input type="search" id="q" placeholder="Buscar jugador" aria-label="Buscar jugador">
      <select id="quarter" aria-label="Cuarto del cuadro"><option value="">Todo el cuadro</option><option>1</option><option>2</option><option>3</option><option>4</option></select>
      <select id="flt" aria-label="Filtro"><option value="">Todos los partidos</option><option value="pend">Solo pendientes</option><option value="value">Solo con valor</option><option value="close">Igualados (favorito &lt; 65%)</option><option value="data">Solo con datos</option></select>
    </div>
    <div id="tbl"></div>`;
  const tbl = sortableTable(el.querySelector('#tbl'), cols, rows, { onRow: (r) => `#/partido/${r.id}`, rowClass: (r) => (r.value ? 'value-row' : ''), initial: { key: 'n', dir: 1 } });
  const apply = () => {
    const q = el.querySelector('#q').value.trim().toLowerCase();
    const qt = el.querySelector('#quarter').value;
    const f = el.querySelector('#flt').value;
    tbl.update(rows.filter((r) => (!q || r.an.toLowerCase().includes(q) || r.bn.toLowerCase().includes(q))
      && (!qt || String(r.quarter) === qt)
      && (f !== 'pend' || !r.played) && (f !== 'value' || r.value) && (f !== 'close' || (r.fav != null && r.fav < 0.65))
      && (f !== 'data' || !r.nodata)));
  };
  el.querySelectorAll('#q, #quarter, #flt').forEach((i) => i.addEventListener('input', apply));
}
