import { esc, pct, fmt, flag, ring, marketsBlock, pname, signed, boardGauge } from '../ui.js';

export default function h2h(el, ctx, [aId, bId, rId]) {
  const sorted = [...ctx.players].sort((x, y) => x.name.localeCompare(y.name, 'es'));
  const opts = (sel) => sorted.map((p) => `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}${p.seed ? ` (${p.seed})` : ''}</option>`).join('');
  aId = ctx.byId[aId] ? aId : 'luke-littler';
  bId = ctx.byId[bId] && bId !== aId ? bId : (aId === 'luke-humphries' ? 'gian-van-veen' : 'luke-humphries');
  rId = ctx.cfg.rounds.some((r) => r.id === rId) ? rId : 'R1';

  el.innerHTML = `<h1>Cara a cara</h1>
    <p class="lede">Elige dos jugadores cualesquiera y la ronda (cambia el número de sets y el peso de la presión). El cálculo se hace aquí mismo con el mismo modelo que el resto de la web.</p>
    <div class="controls">
      <select id="a" aria-label="Jugador A" style="border-color:var(--green)">${opts(aId)}</select>
      <select id="b" aria-label="Jugador B" style="border-color:var(--red)">${opts(bId)}</select>
      <select id="r" aria-label="Ronda">${ctx.cfg.rounds.map((r) => `<option value="${r.id}" ${r.id === rId ? 'selected' : ''}>${esc(r.name)} (mejor de ${r.best_of_sets})</option>`).join('')}</select>
      <button class="btn" id="swap" type="button">Intercambiar</button>
    </div>
    <div id="out"></div>`;
  const go = () => {
    const a = el.querySelector('#a').value, b = el.querySelector('#b').value, r = el.querySelector('#r').value;
    history.replaceState(null, '', `#/cara-a-cara/${a}/${b}/${r}`);
    render(el.querySelector('#out'), ctx, a, b, r);
  };
  el.querySelectorAll('select').forEach((s) => s.addEventListener('change', go));
  el.querySelector('#swap').addEventListener('click', () => {
    const A = el.querySelector('#a'), B = el.querySelector('#b');
    [A.value, B.value] = [B.value, A.value];
    go();
  });
  go();
}

function render(out, ctx, a, b, r) {
  if (a === b) { out.innerHTML = '<p class="muted">Elige dos jugadores distintos.</p>'; return; }
  if (ctx.noData(a) || ctx.noData(b)) {
    const who = [a, b].filter((id) => ctx.noData(id)).map((id) => esc(pname(ctx, id))).join(' ni de ');
    out.innerHTML = `<div class="notice">No hay datos de ${who} en las fuentes, así que no se da ninguna predicción.</div>`;
    return;
  }
  const pred = ctx.simulate(a, b, r);
  const A = ctx.byId[a], B = ctx.byId[b];
  const pa = ctx.prof(a), pb = ctx.prof(b);
  const key = [a, b].sort().join('|');
  const rec = ctx.h2h[key];
  const flip = a > b;
  const wins = rec ? (flip ? [rec.w[1], rec.w[0]] : rec.w) : null;
  const s = (p, path) => path.split('.').reduce((o, k) => o?.[k], p.stats);
  const line = (lbl, path, d = 1, better = 1) => {
    const x = s(A, path), y = s(B, path);
    const cls = (v, w) => (v != null && w != null && (v - w) * better > 0 ? 'style="font-weight:700"' : '');
    return `<tr><td class="pa num" ${cls(x, y)}>${fmt(x, d)}</td><td class="l" style="text-align:center">${lbl}</td><td class="pb num" ${cls(y, x)}>${fmt(y, d)}</td></tr>`;
  };
  out.innerHTML = `
    <section class="stage"><div class="stage-grid">
      ${boardGauge(pred.winner.a, { favName: (pred.winner.a >= .5 ? A : B).name.split(' ').slice(-1)[0] })}
      <div><div class="duel">
        <div class="side a"><div class="pct pa">${pct(pred.winner.a)}</div><div class="name"><a href="#/jugador/${esc(a)}">${esc(A.name)}</a></div><div class="meta">${flag(A.country)}</div></div>
        <div class="vs">contra</div>
        <div class="side b"><div class="pct pb">${pct(pred.winner.b)}</div><div class="name"><a href="#/jugador/${esc(b)}">${esc(B.name)}</a></div><div class="meta">${flag(B.country)}</div></div>
      </div>
      <div class="facts">
        <div class="fact"><b>${wins ? `<span class="pa">${wins[0]}</span> – <span class="pb">${wins[1]}</span>` : '—'}</b><span>Historial directo</span></div>
        <div class="fact"><b>${fmt(pa.avg)} / ${fmt(pb.avg)}</b><span>Nivel del modelo</span></div>
        <div class="fact"><b>${ctx.pressure ? 'Activado' : 'Desactivado'}</b><span>Factor presión</span></div>
      </div></div>
    </div></section>
    <div class="two-col">
      <section><h2>Estadísticas</h2><div class="table-wrap"><table><tbody>
        <tr><td class="pa num"><b>${fmt(pa.avg)}</b></td><td class="l" style="text-align:center">Nivel del modelo</td><td class="pb num"><b>${fmt(pb.avg)}</b></td></tr>
        ${line('Media 3 meses', 'avg.m3', 2)}${line('Media 12 meses', 'avg.m12', 2)}${line('Media en el Mundial', 'avg.worlds', 2)}${line('Primeros 9', 'first9', 2)}
        ${line('Checkout %', 'checkout_pct')}${line('180s por leg', 'per_leg.s180', 2)}${line('Hold %', 'hold_pct')}${line('Break %', 'break_pct')}
        <tr><td class="pa num">${signed(100 * pa.pi, 1)}</td><td class="l" style="text-align:center">Índice de presión</td><td class="pb num">${signed(100 * pb.pi, 1)}</td></tr>
      </tbody></table></div></section>
      <section><h2>Últimos enfrentamientos</h2>${rec?.last?.length ? `<ul class="list-plain">${rec.last.map((m) => {
        const sc = flip ? [m.score[1], m.score[0]] : m.score;
        return `<li class="fav" style="grid-template-columns:6rem 1fr auto"><span class="muted">${m.date}</span><span>${esc(m.event || '')}</span><span class="num">${esc(pname(ctx, m.winner))} ${Math.max(...sc)}-${Math.min(...sc)}</span></li>`;
      }).join('')}</ul>` : '<p class="muted">No se han enfrentado en el histórico cargado.</p>'}</section>
    </div>
    ${marketsBlock(ctx, pred, a, b, {})}`;
}
