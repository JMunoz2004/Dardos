import { esc, pct, odds, fmt, ring, flag, marketsBlock, when, pname, candidates, boardGauge, butterfly, columnBars, signed } from '../ui.js';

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
      ${pickBlock(ctx, m, res)}
      <div class="notice">No hay datos de ${who} en las fuentes, así que no se calculan el ganador ni los mercados del partido en conjunto.</div>
      ${playerOnlyMarkets(ctx, m)}`;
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
        ${sessionFact(ctx, m)}
      </div></div>
    </div></section>
    ${resultBlock}
    ${visuals(ctx, m, pred)}
    <p style="margin-top:1rem"><a href="#/cara-a-cara/${esc(m.a)}/${esc(m.b)}/${m.round}">Comparar estadísticas cara a cara</a></p>
    ${marketsBlock(ctx, pred, m.a, m.b, ctx.oddsFor(mid))}
    <p class="muted" style="font-size:.85rem;margin-top:1rem">Cuota justa = 1 / probabilidad, sin margen de casa. Son estimaciones, no garantías.</p>`;
}

function visuals(ctx, m, pred) {
  const A = ctx.byId[m.a], B = ctx.byId[m.b];
  const sa = A?.stats?.avg || {}, sb = B?.stats?.avg || {};
  const t = ctx.tournament();
  const rows = [
    { label: 'Nivel del modelo', a: ctx.prof(m.a).avg, b: ctx.prof(m.b).avg, min: 80, max: 105 },
    { label: 'Media 3 meses', a: sa.m3, b: sb.m3, min: 80, max: 105, d: 1 },
    { label: 'Media 12 meses', a: sa.m12, b: sb.m12, min: 80, max: 105, d: 1 },
    { label: 'Media en el Mundial', a: sa.worlds, b: sb.worlds, min: 80, max: 105, d: 1 },
    { label: 'Partidos analizados', a: A?.stats?.matches, b: B?.stats?.matches, d: 0 },
    { label: 'Índice de presión', a: 100 * (A?.pressure?.index ?? 0), b: 100 * (B?.pressure?.index ?? 0), min: -5, max: 5, fmt: (x) => signed(x, 1) },
    { label: 'Prob. de título', a: t.players[m.a]?.W, b: t.players[m.b]?.W, fmt: (x) => pct(x, 1) },
  ];
  const S = (ctx.cfg.rounds.find((r) => r.id === m.round).best_of_sets + 1) / 2;
  const scores = [];
  for (let x = 0; x < S; x++) scores.push({ label: `${S}-${x}`, p: pred.correct_score[`${S}-${x}`] || 0, side: 'a' });
  for (let x = S - 1; x >= 0; x--) scores.push({ label: `${x}-${S}`, p: pred.correct_score[`${x}-${S}`] || 0, side: 'b' });

  let legs = Object.entries(pred.dist?.legs || {}).map(([k, v]) => [+k, v]).filter(([, v]) => v >= 0.004).sort((x, y) => x[0] - y[0]);
  if (legs.length > 12) { // agrupar de dos en dos
    const g = [];
    for (let i = 0; i < legs.length; i += 2) g.push([legs[i][0], legs[i][1] + (legs[i + 1]?.[1] || 0), legs[i + 1]?.[0]]);
    legs = g;
  }
  const legItems = legs.map(([k, v, k2]) => ({ label: String(k), p: v, title: k2 ? `${k}-${k2} legs` : `${k} legs` }));

  // siguiente ronda: el otro lado del cuadro
  const nextM = Object.values(ctx.bracket).find((x) => x.from && x.from.includes(m.id));
  let nextHtml = '<p class="muted">Es la final: el ganador es campeón del mundo.</p>';
  if (nextM) {
    const other = nextM.from[0] === m.id ? nextM.from[1] : nextM.from[0];
    const sub = ctx.subtree(other);
    const occ = Object.entries(t.matches[nextM.id] || {}).filter(([id]) => sub.has(id));
    const tot = occ.reduce((a, [, v]) => a + v, 0) || 1;
    const list = occ.map(([id, v]) => [id, v / tot]).slice(0, 4);
    const rname = ctx.cfg.rounds.find((r) => r.id === nextM.round).name.toLowerCase();
    nextHtml = `<p class="muted" style="font-size:.9rem;margin-top:-.2rem">Rival más probable en ${esc(rname)}${nextM.scheduled_utc ? `, ${esc(when(nextM.scheduled_utc))}` : ''}.</p>
      <ul class="legend">${list.map(([id, p]) => `<li><a href="#/jugador/${esc(id)}">${esc(pname(ctx, id))}</a><span class="v">${ctx.noData(id) ? '<span class="tag warn">sin datos</span>' : pct(p)}</span></li>`).join('')}</ul>
      <p style="margin:.6rem 0 0"><a href="#/partido/${esc(nextM.id)}">Ver ese cruce</a></p>`;
  }
  return `<div class="panels">
    <section class="panel" style="grid-column:1/-1"><h3>Cara a cara en números</h3>${butterfly(rows)}</section>
    <section class="panel"><h3>Resultado exacto</h3><p class="muted" style="font-size:.88rem;margin-top:-.2rem">Verde gana ${esc(A?.name)}, rojo gana ${esc(B?.name)}.</p>${columnBars(scores)}</section>
    <section class="panel"><h3>¿Cuántos legs?</h3><p class="muted" style="font-size:.88rem;margin-top:-.2rem">Legs totales del partido; de media ${fmt(pred.total_legs.mean)}.</p>${columnBars(legItems)}</section>
    <section class="panel"><h3>Lo que viene</h3>${nextHtml}</section>
  </div>`;
}

/** Partido con un jugador sin datos: se da como ganador al que sí tiene datos (sin porcentaje). */
function pickBlock(ctx, m, res) {
  const aNo = ctx.noData(m.a), bNo = ctx.noData(m.b);
  if (aNo && bNo) return '<section class="panel" style="margin-top:1rem"><h2 style="margin:0">Sin pronóstico</h2><p class="muted" style="margin:.3rem 0 0">No hay datos de ninguno de los dos jugadores.</p></section>';
  const pick = aNo ? m.b : m.a, other = aNo ? m.a : m.b;
  const P = ctx.byId[pick];
  const hit = res && m.winner ? (m.winner === pick ? '<span class="tag played">Acertado</span>' : '<span class="tag warn">Fallado</span>') : '';
  return `<section class="panel" style="margin-top:1rem">
    <p class="muted" style="margin:0">Pronóstico</p>
    <h2 style="margin:.1rem 0 .3rem">Gana ${esc(P?.name)} ${hit}</h2>
    <p style="margin:0">${esc(P?.name)} tiene datos (nivel ${fmt(ctx.prof(pick).avg, 1)} de media${P?.seed ? `, cabeza de serie ${P.seed}` : ''}) y de ${esc(pname(ctx, other))} no hay ninguno, así que se le da como ganador. Es un criterio simple, sin probabilidad calculada.</p>
  </section>`;
}

/** Mercados solo del jugador con datos (sus 180s, checkouts y media). */
function playerOnlyMarkets(ctx, m) {
  const aNo = ctx.noData(m.a), bNo = ctx.noData(m.b);
  if (aNo === bNo) return '';
  const side = aNo ? 'b' : 'a';
  const me = m[side], other = m[aNo ? 'a' : 'b'];
  const cat = ctx.byId[other]?.category === 'ranked' ? 'un jugador del ranking 33-64' : 'un clasificado';
  const pred = ctx.simulate(m.a, m.b, m.round);
  return `<h2>Mercados de ${esc(pname(ctx, me))}</h2>
    <p class="muted" style="font-size:.9rem;margin-top:-.2rem">Solo los suyos. Para saber cuántos legs dura el partido se supone que ${esc(pname(ctx, other))} juega al nivel típico de ${cat} (${fmt(ctx.prof(other).avg, 1)} de media), así que son estimaciones algo menos fiables que en un partido con datos de los dos. Esperados: ${fmt(pred.s180[side].mean)} 180s en unos ${fmt(pred.total_legs.mean)} legs.</p>
    ${marketsBlock(ctx, pred, m.a, m.b, ctx.oddsFor(m.id), side)}`;
}

function sessionFact(ctx, m) {
  const ses = ctx.sessionOf(m.scheduled_utc);
  if (!ses) return '';
  const ea = ctx.byId[m.a]?.stats?.session?.[ses]?.effect || 0, eb = ctx.byId[m.b]?.stats?.session?.[ses]?.effect || 0;
  const on = ctx.cfg.model.session_factor;
  return `<div class="fact"><b>${ses === 'tarde' ? 'Tarde' : 'Noche'}${on && (ea || eb) ? ` <span class="pa">${signed(ea, 1)}</span> / <span class="pb">${signed(eb, 1)}</span>` : ''}</b><span>${on ? (ea || eb ? 'Ajuste horario de nivel' : 'Sin ajuste horario aún') : 'Factor horario apagado'}</span></div>`;
}
