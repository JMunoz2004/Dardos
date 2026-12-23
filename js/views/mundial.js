// Página «Mundial»: lo que va pasando en el torneo y cómo le va al modelo.
import { esc, pct, fmt, flag, pname, sortableTable, columnBars, when } from '../ui.js';
import { ROUND_ORDER } from '../model.js';

const RN = { R1: '1.ª ronda', R2: '2.ª ronda', R3: '3.ª ronda', R4: '4.ª ronda', QF: 'Cuartos', SF: 'Semis', F: 'Final' };

export default async function mundial(el, ctx) {
  const ts = ctx.tournamentStats;
  const played = Object.values(ctx.bracket).filter((m) => m.winner && m.a && m.b);
  if (!played.length) { el.innerHTML = '<h1>Mundial</h1><p class="muted">Todavía no se ha jugado ningún partido.</p>'; return; }

  // ---------- Partidos jugados con sus estadísticas ----------
  const rows = played.map((m) => {
    const s = m.result.stats || {};
    const t = m.result.start_utc || m.scheduled_utc;
    return { m, a: m.a, b: m.b, round: m.round, t, ses: ctx.sessionOf(t),
      avgA: s.a?.avg ?? null, avgB: s.b?.avg ?? null, s180A: s.a?.s180 ?? null, s180B: s.b?.s180 ?? null };
  });
  // Por jugador
  const per = new Map();
  const add = (id, avg, s180, won) => {
    if (!per.has(id)) per.set(id, { id, n: 0, nAvg: 0, sumAvg: 0, best: null, s180: 0, n180: 0, w: 0 });
    const p = per.get(id);
    p.n++; if (won) p.w++;
    if (avg != null) { p.nAvg++; p.sumAvg += avg; p.best = Math.max(p.best ?? 0, avg); }
    if (s180 != null) { p.s180 += s180; p.n180++; }
  };
  for (const r of rows) { add(r.a, r.avgA, r.s180A, r.m.winner === r.a); add(r.b, r.avgB, r.s180B, r.m.winner === r.b); }
  const players = [...per.values()].map((p) => ({ ...p, name: pname(ctx, p.id), avg: p.nAvg ? p.sumAvg / p.nAvg : null, alive: isAlive(ctx, p.id) }));

  const topAvg = rows.flatMap((r) => [[r.a, r.avgA, r], [r.b, r.avgB, r]]).filter((x) => x[1] != null).sort((x, y) => y[1] - x[1]).slice(0, 8);
  const top180 = rows.flatMap((r) => [[r.a, r.s180A, r], [r.b, r.s180B, r]]).filter((x) => x[1] != null).sort((x, y) => y[1] - x[1]).slice(0, 8);
  const allAvg = rows.flatMap((r) => [r.avgA, r.avgB]).filter((x) => x != null);
  const all180 = rows.filter((r) => r.s180A != null && r.s180B != null);
  const total180 = all180.reduce((a, r) => a + r.s180A + r.s180B, 0);
  const sesAvg = (k) => { const v = rows.filter((r) => r.ses === k).flatMap((r) => [r.avgA, r.avgB]).filter((x) => x != null); return v.length ? [v.reduce((a, x) => a + x, 0) / v.length, v.length] : [null, 0]; };
  const [avgT, nT] = sesAvg('tarde'), [avgN, nN] = sesAvg('noche');

  // ---------- Modelo ----------
  const S = ts?.summary;
  const byId = new Map((ts?.matches || []).map((x) => [x.id, x]));
  const upsets = (ts?.matches || []).filter((x) => x.p_a_pre != null).map((x) => ({ ...x, pw: x.winner === x.a ? x.p_a_pre : 1 - x.p_a_pre }))
    .filter((x) => x.pw < 0.5).sort((x, y) => x.pw - y.pw).slice(0, 8);
  const calib = (S?.calibration || []).filter((b) => b.n);

  // ---------- Horario: jugadores con ajuste ----------
  const sesPlayers = ctx.players.filter((p) => p.stats?.session?.tarde?.n && p.stats?.session?.noche?.n)
    .map((p) => ({ id: p.id, name: p.name, e: p.stats.session.tarde.effect, t: p.stats.session.tarde.avg, n: p.stats.session.noche.avg }))
    .sort((x, y) => Math.abs(y.e) - Math.abs(x.e)).slice(0, 8);

  const roundNow = ROUND_ORDER.find((r) => Object.values(ctx.bracket).some((m) => m.round === r && !m.winner)) || 'F';
  const alive = Object.values(ctx.bracket).filter((m) => m.round === roundNow).flatMap((m) => [m.a, m.b]).filter(Boolean).length;
  const nextM = Object.values(ctx.bracket).filter((m) => !m.winner && m.a && m.b && m.scheduled_utc).sort((x, y) => x.scheduled_utc.localeCompare(y.scheduled_utc))[0];

  const li = (id, v, extra) => `<li><a href="#/jugador/${esc(id)}">${flag(ctx.byId[id]?.country)} ${esc(pname(ctx, id))}</a>${extra ? ` <small class="muted">${extra}</small>` : ''}<span class="v">${v}</span></li>`;

  el.innerHTML = `
    <section class="stage">
      <p class="stage-kicker"><span class="live">En juego: ${esc(ctx.cfg.rounds.find((r) => r.id === roundNow).name)}</span><span>${played.length} de 127 partidos jugados</span>${nextM ? `<span>Siguiente: ${esc(when(nextM.scheduled_utc))}</span>` : ''}</p>
      <h1 style="margin:.4rem 0 .2rem">Mundial en directo</h1>
      <div class="facts">
        <div class="fact"><b>${alive || '—'}</b><span>Jugadores vivos</span></div>
        <div class="fact"><b>${allAvg.length ? fmt(allAvg.reduce((a, x) => a + x, 0) / allAvg.length, 2) : '—'}</b><span>Media de todos los partidos</span></div>
        <div class="fact"><b>${total180}</b><span>180s (${all180.length} partidos con dato)</span></div>
        <div class="fact"><b>${S ? `${S.hits} de ${S.scored}` : '—'}</b><span>Ganadores acertados por el modelo</span></div>
      </div>
    </section>

    ${S ? `<h2 style="margin-top:0">Cómo va el modelo</h2>
    <p class="muted" style="font-size:.9rem;margin-top:-.3rem">${esc(ts.note)} Así se mide de verdad, sin ventaja por saber cómo ha ido el torneo.</p>
    <div class="panels">
      <section class="panel"><h3>Aciertos</h3>
        <div class="facts" style="margin-top:.2rem">
          <div class="fact" style="background:var(--soft);border-color:var(--line)"><b>${pct(S.accuracy, 1)}</b><span class="muted">Ganador acertado (${S.hits} de ${S.scored})</span></div>
          <div class="fact" style="background:var(--soft);border-color:var(--line)"><b>${fmt(S.brier, 3)}</b><span class="muted">Brier (0,25 = moneda al aire)</span></div>
          <div class="fact" style="background:var(--soft);border-color:var(--line)"><b>${S.picks_hit} de ${S.picks}</b><span class="muted">«Gana el que tiene datos»</span></div>
        </div>
        <p class="muted" style="font-size:.85rem;margin-bottom:0">En el backtest de Mundiales anteriores acertaba un ${pct(ctx.cfg.model.calibration?.after?.accuracy ?? 0.7, 0)}.</p>
      </section>
      <section class="panel"><h3>¿Se cumplen las probabilidades?</h3>
        <p class="muted" style="font-size:.88rem;margin-top:-.2rem">Partidos agrupados por la probabilidad que daba el modelo al favorito, y cuántos ganó de verdad.</p>
        ${columnBars(calib.map((b) => ({ label: `${Math.round(100 * b.from)}-${Math.round(100 * b.to)}%`, p: b.won / b.n, side: 'a', title: `${b.won} de ${b.n} (esperado ${pct(b.expected)})` })), { highlightMax: false })}
        <ul class="legend" style="margin-top:.5rem">${calib.map((b) => `<li><span>Favorito al ${Math.round(100 * b.from)}-${Math.round(100 * b.to)}%</span><span class="v">${b.won} de ${b.n} <small class="muted">(esperado ${pct(b.expected)})</small></span></li>`).join('')}</ul>
      </section>
      <section class="panel"><h3>Las mayores sorpresas</h3>
        <p class="muted" style="font-size:.88rem;margin-top:-.2rem">Ganadores a los que el modelo daba menos opciones.</p>
        <ul class="legend">${upsets.map((x) => li(x.winner, pct(x.pw), `a ${esc(pname(ctx, x.winner === x.a ? x.b : x.a))}, ${x.score[0]}-${x.score[1]}`)).join('') || '<li class="muted">Ninguna todavía.</li>'}</ul>
      </section>
    </div>` : ''}

    <h2>Líderes</h2>
    <div class="panels">
      <section class="panel"><h3>Mejores medias en un partido</h3><ul class="legend">${topAvg.map(([id, v, r]) => li(id, fmt(v, 2), `${RN[r.round]}, contra ${esc(pname(ctx, id === r.a ? r.b : r.a))}`)).join('')}</ul></section>
      <section class="panel"><h3>Más 180s en un partido</h3><ul class="legend">${top180.map(([id, v, r]) => li(id, v, `${RN[r.round]}, contra ${esc(pname(ctx, id === r.a ? r.b : r.a))}`)).join('') || '<li class="muted">Sin datos de 180s aún.</li>'}</ul></section>
      <section class="panel"><h3>Tarde o noche</h3>
        <p class="muted" style="font-size:.88rem;margin-top:-.2rem">Media de todos los jugadores según la sesión.</p>
        <div class="facts"><div class="fact" style="background:var(--soft);border-color:var(--line)"><b>${fmt(avgT, 2)}</b><span class="muted">Tarde (${nT} medias)</span></div><div class="fact" style="background:var(--soft);border-color:var(--line)"><b>${fmt(avgN, 2)}</b><span class="muted">Noche (${nN} medias)</span></div></div>
        ${sesPlayers.length ? `<p class="muted" style="font-size:.88rem;margin:.6rem 0 .2rem">Jugadores que ya han jugado en las dos sesiones (ajuste del factor horario):</p>
        <ul class="legend">${sesPlayers.map((x) => li(x.id, `${x.e > 0 ? 'tarde' : x.e < 0 ? 'noche' : 'igual'} ${x.e ? `±${fmt(Math.abs(x.e), 2)}` : ''}`, `${fmt(x.t, 1)} tarde, ${fmt(x.n, 1)} noche`)).join('')}</ul>` : '<p class="muted" style="font-size:.88rem">Nadie ha jugado aún en las dos sesiones.</p>'}
      </section>
    </div>

    <h2>Jugadores en el torneo</h2>
    <div id="tbl"></div>`;

  sortableTable(el.querySelector('#tbl'), [
    { key: 'name', label: 'Jugador', cls: 'l sticky-col', fmt: (r) => `${flag(ctx.byId[r.id]?.country)} <a href="#/jugador/${esc(r.id)}">${esc(r.name)}</a>${r.alive ? '' : ' <span class="tag">eliminado</span>'}` },
    { key: 'n', label: 'Partidos', fmt: (r) => r.n },
    { key: 'w', label: 'Ganados', fmt: (r) => r.w },
    { key: 'avg', label: 'Media', fmt: (r) => fmt(r.avg, 2) },
    { key: 'best', label: 'Mejor media', fmt: (r) => fmt(r.best, 2) },
    { key: 's180', label: '180s', sortVal: (r) => (r.n180 ? r.s180 : null), fmt: (r) => (r.n180 ? r.s180 : '—') },
    { key: 'r180', label: '180s por partido', sortVal: (r) => (r.n180 ? r.s180 / r.n180 : null), fmt: (r) => (r.n180 ? fmt(r.s180 / r.n180, 1) : '—') },
  ], players, { onRow: (r) => `#/jugador/${r.id}`, initial: { key: 'avg', dir: -1 } });
}

function isAlive(ctx, id) {
  return !Object.values(ctx.bracket).some((m) => m.winner && (m.a === id || m.b === id) && m.winner !== id);
}
