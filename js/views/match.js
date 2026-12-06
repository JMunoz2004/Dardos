import { esc, pct, odds, fmt, ring, flag, marketsBlock, when, pname, candidates, boardGauge } from '../ui.js';

export default function match(el, ctx, [mid]) {
  const m = ctx.bracket[mid];
  if (!m) { el.innerHTML = `<p>No existe el partido ${esc(mid)}. <a href="#/cuadro">Volver al cuadro</a></p>`; return; }
  const rinfo = ctx.cfg.rounds.find((r) => r.id === m.round);
  const head = `<p class="muted"><a href="#/cuadro">Cuadro</a> / ${esc(rinfo.name)}, partido ${esc(m.id)}. Al mejor de ${rinfo.best_of_sets} sets. ${esc(when(m.scheduled_utc))}</p>`;

  if (!m.a || !m.b) {
    const t = ctx.tournament();
    const occ = t.matches[mid] || {};
    const side = (k) => {
      const sub = ctx.subtree(m.from[k]);
      return Object.entries(occ).filter(([id]) => sub.has(id)).slice(0, 8);
    };
    const A = m.a ? [[m.a, 1]] : side(0), B = m.b ? [[m.b, 1]] : side(1);
    el.innerHTML = `${head}<h1>Rivales posibles</h1>
      <p class="lede">Todavía no se sabe quién jugará este partido. Estos son los candidatos más probables según la simulación del cuadro. Elige una pareja para ver todas sus predicciones.</p>
      <div class="two-col">${[A, B].map((list, k) => `<section><h2 class="${k ? 'pb' : 'pa'}">Lado ${k ? 'inferior' : 'superior'}</h2><ul class="list-plain">${list.map(([id, p]) => `<li class="fav" style="grid-template-columns:1fr 4rem"><span>${flag(ctx.byId[id]?.country)} <a href="#/jugador/${esc(id)}">${esc(pname(ctx, id))}</a></span><span class="p">${pct(p)}</span></li>`).join('')}</ul></section>`).join('')}</div>
      ${A[0] && B[0] ? `<p><a class="btn primary" style="text-decoration:none;display:inline-block" href="#/cara-a-cara/${esc(A[0][0])}/${esc(B[0][0])}/${m.round}">Predecir ${esc(pname(ctx, A[0][0]))} contra ${esc(pname(ctx, B[0][0]))}</a></p>` : ''}`;
    return;
  }

  const res = m.result && m.winner ? m.result : null;
  const A = ctx.byId[m.a], B = ctx.byId[m.b];
  if (!ctx.hasData(m)) {
    const who = [m.a, m.b].filter((id) => ctx.noData(id)).map((id) => esc(pname(ctx, id))).join(' ni de ');
    const s = res?.stats || {};
    el.innerHTML = `${head}
      <section class="stage"><div class="duel">
        <div class="side a"><div class="name"><a href="#/jugador/${esc(m.a)}">${esc(A?.name)}</a></div><div class="meta">${flag(A?.country)} ${ctx.noData(m.a) ? 'sin datos' : ''}</div></div>
        <div class="vs">contra</div>
        <div class="side b"><div class="name"><a href="#/jugador/${esc(m.b)}">${esc(B?.name)}</a></div><div class="meta">${ctx.noData(m.b) ? 'sin datos' : ''} ${flag(B?.country)}</div></div>
      </div></section>
      ${res ? `<section><h2>Resultado</h2><p class="num" style="font-size:2.4rem;margin:0"><span class="pa">${res.score[0]}</span> – <span class="pb">${res.score[1]}</span></p>${s.a?.avg || s.b?.avg ? `<p>Medias: ${fmt(s.a?.avg, 2)} / ${fmt(s.b?.avg, 2)}</p>` : ''}</section>` : ''}
      <div class="notice">No hay datos de ${who} en las fuentes, así que no se da ninguna predicción para este partido.</div>`;
    return;
  }
  const pred = ctx.matchPred(mid) || ctx.simulate(m.a, m.b, m.round);
  let resultBlock = '';
  if (res) {
    const s = res.stats || {};
    const line = (lbl, k, d = 0) => (s.a?.[k] != null || s.b?.[k] != null ? `<tr><td class="l">${lbl}</td><td class="pa num">${fmt(s.a?.[k], d)}</td><td class="pb num">${fmt(s.b?.[k], d)}</td></tr>` : '');
    resultBlock = `<section><h2>Resultado</h2><p class="num" style="font-size:2.4rem;margin:0"><span class="pa">${res.score[0]}</span> – <span class="pb">${res.score[1]}</span></p>
      <div class="table-wrap" style="max-width:480px"><table><tbody>${line('Media', 'avg', 2)}${line('Primeros 9', 'first9', 2)}${line('180s', 's180')}${line('140+', 's140')}${line('Checkout %', 'checkout_pct', 1)}${line('Cierre más alto', 'highest_co')}${line('Checkouts 100+', 'co_100plus')}</tbody></table></div>
      <p class="muted" style="font-size:.9rem">Antes del partido el modelo daba a ${esc(A?.name)} un ${pct(pred.winner.a)} de ganar${res.source ? `. Fuente: ${esc(res.source)}` : ''}.</p></section>`;
  }
  el.innerHTML = `${head}
    <section class="stage"><div class="stage-grid">
      ${boardGauge(pred.winner.a, { favName: (pred.winner.a >= .5 ? A : B)?.name?.split(' ').slice(-1)[0], label: `${A?.name} ${pct(pred.winner.a)}, ${B?.name} ${pct(pred.winner.b)}` })}
      <div><div class="duel">
        <div class="side a"><div class="pct pa">${pct(pred.winner.a)}</div><div class="name"><a href="#/jugador/${esc(m.a)}">${esc(A?.name)}</a></div><div class="meta">${flag(A?.country)} media ${fmt(ctx.prof(m.a).avg)}, presión ${fmt(100 * ctx.prof(m.a).pi, 1)}</div></div>
        <div class="vs">contra</div>
        <div class="side b"><div class="pct pb">${pct(pred.winner.b)}</div><div class="name"><a href="#/jugador/${esc(m.b)}">${esc(B?.name)}</a></div><div class="meta">media ${fmt(ctx.prof(m.b).avg)}, presión ${fmt(100 * ctx.prof(m.b).pi, 1)} ${flag(B?.country)}</div></div>
      </div>
      <div class="facts">
        <div class="fact"><b><span class="pa">${pct(pred.leg.aServe)}</span> / <span class="pb">${pct(1 - pred.leg.bServe)}</span></b><span>Legs ganados con su saque</span></div>
        <div class="fact"><b>${odds(1 / pred.winner.a)} / ${odds(1 / pred.winner.b)}</b><span>Cuota justa</span></div>
        <div class="fact"><b>${pct(pred.exact, 1)}</b><span>Cálculo exacto (Monte Carlo ${pct(pred.winner.a, 1)})</span></div>
        <div class="fact"><b>${ctx.pressure ? 'Activado' : 'Desactivado'}</b><span>Factor presión</span></div>
      </div></div>
    </div></section>
    ${resultBlock}
    <p style="margin-top:1rem"><a href="#/cara-a-cara/${esc(m.a)}/${esc(m.b)}/${m.round}">Comparar estadísticas cara a cara</a></p>
    ${marketsBlock(ctx, pred, m.a, m.b, ctx.oddsFor(mid))}
    <p class="muted" style="font-size:.85rem;margin-top:1rem">Cuota justa = 1 / probabilidad, sin margen de casa. Son estimaciones, no garantías.</p>`;
}
