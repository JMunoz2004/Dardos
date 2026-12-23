import { esc, pct, odds, fmt, flag, matchCard, when, madridDate, pname, boardGauge, ring, chartTheme } from '../ui.js';
import { outrightRows, marketRows } from '../markets.js';
import { ROUND_ORDER } from '../model.js';

const SESSION_FMT = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const byTime = (x, y) => (x.scheduled_utc || '9999').localeCompare(y.scheduled_utc || '9999')
  || (x.session_order || 9) - (y.session_order || 9)
  || ROUND_ORDER.indexOf(x.round) - ROUND_ORDER.indexOf(y.round) || x.id.localeCompare(y.id);

export default function home(el, ctx) {
  const ms = Object.values(ctx.bracket);
  const pending = ms.filter((m) => m.a && m.b && !m.winner).sort(byTime);
  const played = ms.filter((m) => m.winner).length;
  const champion = ctx.bracket['F-01']?.winner;
  const next = pending.find((m) => ctx.hasData(m));
  const firstStart = ms.map((m) => m.scheduled_utc).filter(Boolean).sort()[0];
  const now = new Date();
  // días de calendario en hora de España (el 11 por la mañana ya es "hoy")
  const dayNum = (d) => Date.parse(madridDate(d) + 'T00:00:00Z') / 864e5;
  const startsIn = firstStart && !played ? dayNum(new Date(firstStart)) - dayNum(now) : -1;
  const daysToStart = Math.max(0, startsIn);

  // ---------- Escenario ----------
  let stage = '';
  if (champion) {
    stage = `<section class="stage"><p class="stage-kicker">Final terminada</p><h1>${esc(pname(ctx, champion))}, campeón del mundo</h1></section>`;
  } else if (next) {
    const pred = ctx.matchPred(next.id);
    const A = ctx.byId[next.a], B = ctx.byId[next.b];
    const top = Object.entries(pred.correct_score).sort((x, y) => y[1] - x[1])[0];
    const r = ctx.cfg.rounds.find((x) => x.id === next.round);
    const fav = pred.winner.a >= pred.winner.b ? A : B;
    const isFirstNight = next.scheduled_utc === firstStart && startsIn >= 0;
    stage = `<section class="stage" aria-label="Partido destacado">
      ${startsIn > 0 ? `<div class="countdown"><b>${daysToStart}</b><span>${daysToStart === 1 ? 'día' : 'días'} para el primer dardo en Alexandra Palace</span></div>`
        : startsIn === 0 ? '<div class="countdown"><span style="font-size:1.6rem;color:var(--sisal)">Hoy empieza el Mundial</span></div>' : ''}
      <p class="stage-kicker" style="margin-top:.6rem">${isFirstNight ? '<span class="live">Noche inaugural</span>' : '<span class="live">Siguiente con predicción</span>'}<span>${esc(r.name)}, al mejor de ${r.best_of_sets} sets</span><span>${esc(when(next.scheduled_utc))}</span></p>
      <div class="stage-grid">
        ${boardGauge(pred.winner.a, { favName: fav?.name?.split(' ').slice(-1)[0], label: `${A?.name} ${pct(pred.winner.a)}, ${B?.name} ${pct(pred.winner.b)}` })}
        <div>
          <div class="duel">
            <div class="side a"><div class="pct pa">${pct(pred.winner.a)}</div><div class="name"><a href="#/jugador/${esc(next.a)}">${esc(A?.name)}</a></div><div class="meta">${flag(A?.country)} ${A?.seed ? `Cabeza de serie ${A.seed}` : 'Sin cabeza de serie'}</div></div>
            <div class="vs">contra</div>
            <div class="side b"><div class="pct pb">${pct(pred.winner.b)}</div><div class="name"><a href="#/jugador/${esc(next.b)}">${esc(B?.name)}</a></div><div class="meta">${B?.seed ? `Cabeza de serie ${B.seed}` : 'Sin cabeza de serie'} ${flag(B?.country)}</div></div>
          </div>
          <div class="facts">
            <div class="fact"><b>${odds(1 / pred.winner.a)} / ${odds(1 / pred.winner.b)}</b><span>Cuota justa</span></div>
            <div class="fact"><b>${top[0]}</b><span>Resultado más probable (${pct(top[1])})</span></div>
            <div class="fact"><b>${fmt(pred.s180.total.mean)}</b><span>180s esperados (estimación)</span></div>
            <div class="fact"><b>${fmt(pred.total_legs.mean)}</b><span>Legs esperados</span></div>
          </div>
          <a class="btn primary" href="#/partido/${esc(next.id)}">Ver todos los mercados</a>
        </div>
      </div>
    </section>`;
  }

  // ---------- Próximas sesiones ----------
  const today = madridDate();
  const todays = pending.filter((m) => m.scheduled_utc && madridDate(new Date(m.scheduled_utc)) === today);
  const upcoming = (todays.length ? todays : pending).filter((m) => m.scheduled_utc);
  const sessions = [];
  for (const m of upcoming) {
    let s = sessions.find((x) => x.t === m.scheduled_utc);
    if (!s) { if (sessions.length >= 3) break; s = { t: m.scheduled_utc, list: [] }; sessions.push(s); }
    s.list.push(m);
  }
  const sessionsHtml = sessions.map((s) => {
    const h = new Date(s.t).getUTCHours();
    return `<div class="session-title"><h3>${esc(cap(SESSION_FMT.format(new Date(s.t))))}</h3><small class="muted">${h < 15 ? 'Sesión de tarde' : 'Sesión de noche'}, ${s.list.length} partidos</small></div>
      <div class="grid">${s.list.map((m) => matchCard(ctx, m, { showWhen: false })).join('')}</div>`;
  }).join('');

  // ---------- Favoritos ----------
  const t = ctx.tournament();
  const out = outrightRows(t, ctx.byId, ctx.odds.outright, ctx.cfg).filter((r) => !ctx.noData(r.id)).slice(0, 12);
  const maxW = out[0]?.p || 1;
  const favs = out.map((r, i) => `<a class="fav" href="#/jugador/${esc(r.id)}"><span class="rank">${i + 1}</span><span>${flag(ctx.byId[r.id]?.country)} ${esc(r.selection)}${r.value ? ' <span class="tag value">valor</span>' : ''}<div class="bar" style="margin-top:.25rem"><i style="width:${(100 * r.p / maxW).toFixed(1)}%"></i></div></span><span class="p">${pct(r.p, 1)}</span><small>justa ${odds(r.fair)}${r.odds ? `<br>casa ${odds(r.odds)}` : ''}</small></a>`).join('');

  // ---------- Valor ----------
  const valueRows = [];
  for (const mid of Object.keys(ctx.odds.matches || {})) {
    const m = ctx.bracket[mid];
    if (!m?.a || !m?.b || m.winner || !ctx.hasData(m)) continue;
    const pred = ctx.matchPred(mid);
    for (const r of marketRows(pred, { a: pname(ctx, m.a), b: pname(ctx, m.b) }, ctx.oddsFor(mid), ctx.cfg)) if (r.value) valueRows.push({ m, r });
  }
  valueRows.sort((x, y) => y.r.ev - x.r.ev);
  const nodata = ctx.players.filter((p) => ctx.noData(p.id)).length;

  // ---------- Sorpresas e igualados ----------
  const withPred = pending.filter((m) => ctx.hasData(m)).map((m) => {
    const p = ctx.matchPred(m.id);
    const favSide = p.winner.a >= p.winner.b ? 'a' : 'b';
    const dog = favSide === 'a' ? 'b' : 'a';
    return { m, p, fav: m[favSide], dog: m[dog], pDog: p.winner[dog], pa: p.winner.a };
  });
  const upsets = withPred.filter((x) => ctx.byId[x.fav]?.seed && !ctx.byId[x.dog]?.seed).sort((x, y) => y.pDog - x.pDog).slice(0, 6);
  const upsetIds = new Set(upsets.map((x) => x.m.id));
  const close = withPred.filter((x) => !upsetIds.has(x.m.id)).sort((x, y) => Math.abs(x.pa - 0.5) - Math.abs(y.pa - 0.5)).slice(0, 6);
  const upsetRow = (x, dogFirst) => `<a class="upset" href="#/partido/${esc(x.m.id)}">
      <span class="who">${flag(ctx.byId[dogFirst ? x.dog : x.m.a]?.country)} ${esc(pname(ctx, dogFirst ? x.dog : x.m.a))}</span>
      <span class="p ${dogFirst ? (x.dog === x.m.a ? 'pa' : 'pb') : 'pa'}">${pct(dogFirst ? x.pDog : x.pa)}</span>
      <span class="vs">contra ${ctx.byId[dogFirst ? x.fav : x.m.b]?.seed ? `(${ctx.byId[dogFirst ? x.fav : x.m.b].seed}) ` : ''}${esc(pname(ctx, dogFirst ? x.fav : x.m.b))}, ${esc(x.m.scheduled_utc ? when(x.m.scheduled_utc).replace(' (hora de España)', '') : '')}</span>
      ${ring(x.pa)}</a>`;

  // ---------- Cuartos del cuadro ----------
  const quarters = [1, 2, 3, 4].map((q) => {
    const ids = new Set(Object.values(ctx.bracket).filter((m) => m.round === 'R1' && m.quarter === q).flatMap((m) => [m.a, m.b]));
    const list = [...ids].filter((id) => !ctx.noData(id)).map((id) => ({ id, p: t.players[id]?.SF || 0, w: t.players[id]?.W || 0 })).sort((x, y) => y.p - x.p);
    const top = list.slice(0, 4);
    const rest = Math.max(0, 1 - top.reduce((a, x) => a + x.p, 0));
    return { q, top, rest, champ: list.reduce((a, x) => a + x.w, 0) };
  });
  const th = typeof document !== 'undefined' ? chartTheme() : { series: [] };
  const quartersHtml = quarters.map(({ q, top, rest, champ }) => `<div class="quarter">
      <h3>Cuarto ${q}</h3><small class="muted">${pct(champ)} de que salga de aquí el campeón</small>
      <div class="stack" role="img" aria-label="Probabilidad de ganar el cuarto ${q}">${top.map((x, i) => `<i style="width:${(100 * x.p).toFixed(1)}%;background:${th.series[i]}"></i>`).join('')}<i style="width:${(100 * rest).toFixed(1)}%;background:var(--line)"></i></div>
      <ul class="legend">${top.map((x, i) => `<li><span class="sw" style="background:${th.series[i]}"></span><a href="#/jugador/${esc(x.id)}">${esc(pname(ctx, x.id))}</a><span class="v">${pct(x.p)}</span></li>`).join('')}
        <li><span class="sw" style="background:var(--line)"></span><span class="muted">Resto</span><span class="v muted">${pct(rest)}</span></li></ul>
    </div>`).join('');
  const race = out.slice(0, 6);

  el.innerHTML = `
    ${stage}
    ${ctx.tournamentStats?.summary?.scored ? `<a class="panel" href="#/mundial" style="display:flex;gap:1rem;align-items:center;justify-content:space-between;text-decoration:none;margin-bottom:1.5rem">
      <span><b style="font:700 1.25rem var(--cond)">Cómo va el modelo en el Mundial</b><br><span class="muted" style="font-size:.9rem">${played} partidos jugados. Líderes, sorpresas y tarde frente a noche.</span></span>
      <span style="text-align:right"><b class="num" style="font-size:2rem;color:var(--green)">${pct(ctx.tournamentStats.summary.accuracy)}</b><br><small class="muted">${ctx.tournamentStats.summary.hits} de ${ctx.tournamentStats.summary.scored} acertados</small></span></a>` : ''}
    <h2 style="margin-top:0">${todays.length ? 'Hoy' : 'Próximas sesiones'}</h2>
    ${sessionsHtml || '<p class="muted">No hay partidos pendientes con horario.</p>'}
    <p style="margin-top:1rem"><a href="#/primera-ronda">Ver los 64 partidos de primera ronda</a></p>
    <section class="panel" style="margin-top:2rem">
      <h2>Carrera por el título</h2>
      <p class="muted" style="font-size:.9rem">Probabilidad de seguir vivo en cada ronda para los seis favoritos.</p>
      <div class="chart-lg"><canvas id="race-chart" aria-label="Probabilidad de llegar a cada ronda de los seis favoritos"></canvas></div>
      <p id="race-note" class="muted" style="font-size:.85rem"></p>
    </section>
    <div class="panels">
      <section class="panel"><h2>Sorpresas en el radar</h2><p class="muted" style="font-size:.9rem">Cabezas de serie con más riesgo: la probabilidad es la del jugador sin cabeza de serie.</p>
        ${upsets.length ? upsets.map((x) => upsetRow(x, true)).join('') : '<p class="muted">No hay cruces de este tipo con datos.</p>'}</section>
      <section class="panel"><h2>Los más igualados</h2><p class="muted" style="font-size:.9rem">Partidos con datos donde ninguno pasa del 60%.</p>
        ${close.filter((x) => Math.max(x.pa, 1 - x.pa) <= 0.6).map((x) => upsetRow(x, false)).join('') || '<p class="muted">Ningún partido tan igualado.</p>'}</section>
    </div>
    <h2>Los cuatro cuartos del cuadro</h2>
    <p class="muted" style="font-size:.9rem;margin-top:-.3rem">Quién tiene más opciones de ganar cada sección y llegar a semifinales.</p>
    <div class="quarters">${quartersHtml}</div>
    <div class="two-col">
      <section><h2>Favoritos al título</h2>
        <p class="muted" style="font-size:.9rem">Probabilidad de ganar el Mundial tras ${t.n.toLocaleString('es-ES')} simulaciones del cuadro${ctx.pressure ? ', con el factor presión activado' : ''}.</p>
        <div>${favs}</div>
      </section>
      <section><h2>Valor frente a tus cuotas</h2>
        ${valueRows.length ? `<ul class="list-plain">${valueRows.slice(0, 12).map(({ m, r }) => `<li class="fav" style="grid-template-columns:1fr auto auto"><a href="#/partido/${esc(m.id)}">${esc(r.market)}: ${esc(r.selection)}</a><span class="num">${pct(r.p)}, justa ${odds(r.fair)}</span><span class="ev-pos num">${odds(r.odds)} (+${(100 * r.ev).toFixed(0)}%)</span></li>`).join('')}</ul>
          <p class="muted" style="font-size:.85rem">Valor esperado = probabilidad del modelo × cuota − 1. Solo se marcan las selecciones por encima del ${(100 * ctx.cfg.model.value_threshold_ev).toFixed(0)}%.</p>`
        : '<p class="muted">No hay ninguna selección con valor con las cuotas cargadas. Añade las tuyas en <code>data/odds.json</code>; el README explica cómo.</p>'}
      </section>
    </div>
    ${nodata ? `<p class="muted" style="font-size:.85rem;margin-top:2rem">${nodata} jugadores no tienen datos en las fuentes; sus partidos aparecen como «sin datos», sin predicción.</p>` : ''}`;

  const charts = [];
  const canvas = el.querySelector('#race-chart');
  if (canvas && window.Chart && race.length) {
    const c = chartTheme();
    const keys = ['R2', 'R3', 'R4', 'QF', 'SF', 'F', 'W'];
    charts.push(new window.Chart(canvas, {
      type: 'line',
      data: {
        labels: ['2R', '3R', '4R', 'Cuartos', 'Semis', 'Final', 'Campeón'],
        datasets: race.map((r, i) => ({
          label: pname(ctx, r.id), data: keys.map((k) => +(100 * (t.players[r.id]?.[k] || 0)).toFixed(1)),
          borderColor: c.series[i], backgroundColor: c.series[i], tension: 0.3, pointRadius: 3, borderWidth: i === 0 ? 3.5 : 2,
        })),
      },
      options: {
        maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { position: 'bottom', labels: { color: c.ink, boxWidth: 12, usePointStyle: true } },
          tooltip: { callbacks: { label: (it) => `${it.dataset.label}: ${it.parsed.y}%` } } },
        scales: {
          x: { ticks: { color: c.muted }, grid: { display: false } },
          y: { min: 0, max: 100, ticks: { color: c.muted, callback: (v) => v + '%' }, grid: { color: c.line } },
        },
      },
    }));
  } else if (canvas) {
    canvas.parentElement.style.display = 'none';
    el.querySelector('#race-note').textContent = 'No se ha podido cargar la librería de gráficas.';
  }
  return { destroy() { charts.forEach((ch) => ch.destroy()); } };
}
