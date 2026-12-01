import { esc, pct, odds, fmt, ring, playerLink, flag, matchCard, when, madridDate, pname } from '../ui.js';
import { outrightRows, marketRows } from '../markets.js';
import { ROUND_ORDER } from '../model.js';

export default function home(el, ctx) {
  const ms = Object.values(ctx.bracket);
  const pending = ms.filter((m) => m.a && m.b && !m.winner)
    .sort((x, y) => (x.scheduled_utc || '9999').localeCompare(y.scheduled_utc || '9999') || ROUND_ORDER.indexOf(x.round) - ROUND_ORDER.indexOf(y.round) || x.id.localeCompare(y.id));
  const today = madridDate();
  const todays = ms.filter((m) => m.scheduled_utc && madridDate(new Date(m.scheduled_utc)) === today);
  const next = pending[0];
  const champion = ctx.bracket['F-01']?.winner;

  let hero = '';
  if (champion) {
    hero = `<section class="oche"><p class="when">Final terminada</p><h1>${esc(pname(ctx, champion))}, campeón del mundo</h1></section>`;
  } else if (next) {
    const pred = ctx.matchPred(next.id);
    const A = ctx.byId[next.a], B = ctx.byId[next.b];
    const top = Object.entries(pred.correct_score).sort((x, y) => y[1] - x[1])[0];
    const rname = ctx.cfg.rounds.find((r) => r.id === next.round);
    hero = `<section class="oche" aria-label="Próximo partido">
      <p class="when">${esc(rname.name)}, al mejor de ${rname.best_of_sets} sets. ${esc(when(next.scheduled_utc))}</p>
      <div class="duel">
        <div class="side a"><div class="pct pa">${pct(pred.winner.a)}</div><div class="name"><a href="#/jugador/${esc(next.a)}">${esc(A?.name)}</a></div><div class="meta">${flag(A?.country)} ${A?.seed ? `Cabeza de serie ${A.seed}` : 'Sin cabeza de serie'}</div></div>
        <div class="vs">contra</div>
        <div class="side b"><div class="pct pb">${pct(pred.winner.b)}</div><div class="name"><a href="#/jugador/${esc(next.b)}">${esc(B?.name)}</a></div><div class="meta">${B?.seed ? `Cabeza de serie ${B.seed}` : 'Sin cabeza de serie'} ${flag(B?.country)}</div></div>
      </div>
      ${ring(pred.winner.a, 'big')}
      <div class="oche-facts">
        <span>Cuota justa <b>${odds(1 / pred.winner.a)}</b> / <b>${odds(1 / pred.winner.b)}</b></span>
        <span>Resultado más probable <b>${top[0]}</b> (${pct(top[1])})</span>
        <span>180s esperados <b>${fmt(pred.s180.total.mean)}</b></span>
        <span>Algún 170 <b>${pct(pred.co_170.any, 1)}</b></span>
        <span>Nueve dardos <b>${pct(pred.nine_darter, 1)}</b></span>
      </div>
      <p style="margin:.8rem 0 0"><a class="btn primary" href="#/partido/${esc(next.id)}" style="text-decoration:none;display:inline-block">Ver todos los mercados</a></p>
    </section>`;
  }

  const list = todays.length ? todays : pending.slice(1, 9);
  const listTitle = todays.length ? 'Partidos de hoy' : 'Siguientes partidos';

  const t = ctx.tournament();
  const out = outrightRows(t, ctx.byId, ctx.odds.outright, ctx.cfg).slice(0, 12);
  const maxW = out[0]?.p || 1;
  const favs = out.map((r, i) => {
    const id = r.id;
    return `<a class="fav" href="#/jugador/${esc(id)}"><span class="muted num">${i + 1}</span><span>${flag(ctx.byId[id]?.country)} ${esc(r.selection)}${r.value ? ' <span class="tag value">valor</span>' : ''}<div class="bar" style="margin-top:.2rem"><i style="width:${(100 * r.p / maxW).toFixed(1)}%"></i></div></span><span class="p">${pct(r.p, 1)}</span><small>justa ${odds(r.fair)}${r.odds ? `<br>casa ${odds(r.odds)}` : ''}</small></a>`;
  }).join('');

  const valueRows = [];
  for (const mid of Object.keys(ctx.odds.matches || {})) {
    const m = ctx.bracket[mid];
    if (!m?.a || !m?.b || m.winner) continue;
    const pred = ctx.matchPred(mid);
    for (const r of marketRows(pred, { a: pname(ctx, m.a), b: pname(ctx, m.b) }, ctx.oddsFor(mid), ctx.cfg)) if (r.value) valueRows.push({ m, r });
  }
  valueRows.sort((x, y) => y.r.ev - x.r.ev);

  const sample = ctx.players.filter((p) => p.data_quality === 'ejemplo').length;
  const nodata = ctx.players.filter((p) => p.data_quality === 'sin datos').length;

  el.innerHTML = `
    ${sample || nodata ? `<div class="notice">${sample ? `${sample} jugadores llevan estadísticas de ejemplo aproximadas` : ''}${sample && nodata ? ' y ' : ''}${nodata ? `${nodata} aún no tienen datos (el modelo usa una estimación según su cabeza de serie)` : ''}. Se sustituyen automáticamente cuando se ejecuta la descarga del histórico. <a href="#/como-funciona">Cómo cargar datos reales</a>.</div>` : ''}
    ${hero}
    <h2>${listTitle}</h2>
    ${list.length ? `<div class="grid">${list.map((m) => matchCard(ctx, m)).join('')}</div>` : '<p class="muted">No hay partidos pendientes con los dos jugadores decididos.</p>'}
    <div class="two-col">
      <section><h2>Favoritos al título</h2>
        <p class="muted" style="font-size:.9rem">Probabilidad de ganar el Mundial tras ${t.n.toLocaleString('es-ES')} simulaciones del cuadro${ctx.pressure ? ', con el factor presión activado' : ', sin factor presión'}.</p>
        <div>${favs}</div>
        <p><a href="#/cuadro">Ver el cuadro completo</a></p>
      </section>
      <section><h2>Valor frente a tus cuotas</h2>
        ${valueRows.length ? `<ul class="list-plain">${valueRows.slice(0, 12).map(({ m, r }) => `<li class="fav" style="grid-template-columns:1fr auto auto"><a href="#/partido/${esc(m.id)}">${esc(r.market)}: ${esc(r.selection)}</a><span class="num">${pct(r.p)} · justa ${odds(r.fair)}</span><span class="ev-pos num">${odds(r.odds)} (+${(100 * r.ev).toFixed(0)}%)</span></li>`).join('')}</ul>
          <p class="muted" style="font-size:.85rem">Valor esperado = probabilidad del modelo × cuota − 1. Solo se marcan las selecciones por encima del ${(100 * ctx.cfg.model.value_threshold_ev).toFixed(0)}%.</p>`
        : '<p class="muted">No hay ninguna selección con valor con las cuotas cargadas. Añade las tuyas en <code>data/odds.json</code>; el README explica cómo.</p>'}
      </section>
    </div>`;
}
