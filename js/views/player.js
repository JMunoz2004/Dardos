import { esc, pct, fmt, flag, signed, pname, matchCard, initials, percentile } from '../ui.js';
import { ROUND_ORDER } from '../model.js';

const COMP_LABELS = {
  tv_vs_floor: ['Torneos televisados frente a suelo', 'Diferencia de nivel (media + checkout) en Mundial y grandes torneos de TV respecto a Players Championships.'],
  late_vs_early: ['Rondas finales frente a primeras', 'Nivel en cuartos, semis y finales respecto a primeras rondas.'],
  deciders: ['Set o leg decisivo', 'Victorias en partidos que llegan al final frente a las esperadas por nivel.'],
  match_darts: ['Dardos de partido', 'Conversión de dardos de partido frente a su checkout habitual.'],
  comebacks: ['Remontadas', 'Partidos ganados yendo por detrás menos partidos perdidos yendo por delante.'],
  vs_top16: ['Contra el top 16', 'Nivel ante rivales del top 16 frente al resto.'],
  ally_pally: ['Alexandra Palace', 'Nivel en el Mundial frente al resto del calendario.'],
};
const RLBL = { R1: '1R', R2: '2R', R3: '3R', R4: '4R', QF: 'Cuartos', SF: 'Semis', F: 'Final', W: 'Campeón' };

export default async function player(el, ctx, [id]) {
  const p = ctx.byId[id];
  if (!p) { el.innerHTML = `<p>No encuentro a ese jugador. <a href="#/jugadores">Ver la lista</a></p>`; return; }
  const s = p.stats || {};
  const a = s.avg || {};
  const prof = ctx.prof(id);
  const pr = p.pressure || { index: 0, components: {} };
  const t = ctx.tournament();
  const tp = t.players[id] || {};

  const stat = (label, v, d = 1, suffix = '') => (v == null ? '' : `<div><b>${typeof v === 'number' ? fmt(v, d) + suffix : esc(v)}</b><span>${label}</span></div>`);
  const statsGrid = p.stats ? `<div class="stat-grid">
      ${stat('Media ponderada por recencia', a.weighted, 2)}${stat('Últimos 3 meses', a.m3, 2)}${stat('Últimos 6 meses', a.m6, 2)}${stat('Últimos 12 meses', a.m12, 2)}
      ${stat('Global', a.all, 2)}${stat('Solo Mundial', a.worlds, 2)}${stat('Solo formato sets', a.sets, 2)}${stat('Primeros 9 dardos', s.first9, 2)}
      ${stat('Checkout', s.checkout_pct, 1, '%')}${stat('Dobles', s.doubles_pct, 1, '%')}${stat('180s por leg', s.per_leg?.s180, 2)}${stat('140+ por leg', s.per_leg?.s140, 2)}
      ${stat('100+ por leg', s.per_leg?.s100, 2)}${stat('Cierre más alto', s.highest_co, 0)}${stat('Checkouts de 100+', s.co_100plus, 0)}${stat('Checkouts de 170', s.co_170, 0)}
      ${stat('Cierres en bull', s.bull_finishes, 0)}${stat('Legs ganados con su saque', s.hold_pct, 1, '%')}${stat('Legs ganados al saque rival', s.break_pct, 1, '%')}${stat('Legs de 12 dardos o menos', s.legs_12_or_less, 0)}
      ${stat('Nueve dardos', s.nine_darters, 0)}${stat('Partidos', s.matches, 0)}${stat('Variabilidad de su media (±)', s.avg_vol, 1)}${stat('Legs jugados', s.legs_played, 0)}${stat('Fuente', p.data_quality)}
    </div>${s.checkout_pct == null ? '<p class="muted" style="font-size:.85rem">Checkout, 180s y hold/break no están en las fuentes públicas usadas; el modelo emplea valores medios del circuito ajustados por nivel. Puedes añadirlos con <code>manual/player_stats.csv</code>.</p>' : ''}` : `<div class="notice">No hay datos de ${esc(p.name)} en las fuentes (no ha jugado torneos con cuadro y medias publicadas), así que no se dan predicciones de sus partidos.</div>`;

  const pi = pr.index || 0;
  const pos = 50 + Math.max(-1, Math.min(1, pi / 0.05)) * 50;
  const comps = Object.entries(pr.components || {});
  const piText = pi > 0.002 ? `gana unos ${fmt(100 * pi, 1)} puntos porcentuales más de legs de lo que marca su nivel cuando el partido aprieta`
    : pi < -0.002 ? `pierde unos ${fmt(-100 * pi, 1)} puntos porcentuales de legs respecto a su nivel cuando el partido aprieta` : 'rinde igual bajo presión que en partidos normales, o no hay muestra para decir otra cosa';
  const pressureBlock = `<section><h2>Índice de presión</h2>
    <p><b class="num" style="font-size:2rem">${signed(100 * pi, 1)}</b> <span class="muted">puntos de probabilidad de leg</span></p>
    <div class="pi-scale" role="img" aria-label="Índice ${signed(100 * pi, 1)} en una escala de −5 a +5"><span class="zero"></span><span class="mark" style="left:${pos}%"></span></div>
    <div style="display:flex;justify-content:space-between;font-size:.8rem" class="muted"><span>−5: se bloquea</span><span>0</span><span>+5: crece</span></div>
    <p>${esc(p.name)} ${piText}. Basado en <b>${pr.n_high ?? 0}</b> partidos de presión alta${pr.shrink != null ? `; el valor bruto (${signed(100 * (pr.raw || 0), 1)}) se reduce al ${pct(pr.shrink)} por tamaño de muestra` : ''}.${pr.note ? ` ${esc(pr.note)}` : ''}</p>
    ${comps.length ? `<div class="table-wrap"><table><thead><tr><th class="l">Componente</th><th>Efecto</th><th>Partidos</th></tr></thead><tbody>
      ${comps.map(([k, c]) => `<tr><td class="l" style="white-space:normal"><b>${COMP_LABELS[k]?.[0] || k}</b><br><small>${COMP_LABELS[k]?.[1] || ''}${c.win_pct != null ? ` Real ${c.win_pct}% frente a esperado ${c.expected_pct}%.` : ''}${c.conv_pct != null ? ` Conversión ${c.conv_pct}%${c.saved_pct != null ? `, salva el ${c.saved_pct}% de los del rival` : ''}.` : ''}${c.won_from_behind != null ? ` ${c.won_from_behind} remontadas, ${c.lost_from_ahead} ventajas perdidas.` : ''}</small></td>
        <td class="${c.value > 0 ? 'pa' : 'pb'} num">${signed(100 * c.value, 1)}</td><td>${c.n}</td></tr>`).join('')}</tbody></table></div>` : ''}
    ${pr.high_low ? `<p class="muted" style="font-size:.9rem">Presión alta: media ${fmt(pr.high_low.avg_high)} y checkout ${fmt(pr.high_low.co_high)}% (${pr.high_low.n_high} partidos). Presión baja: media ${fmt(pr.high_low.avg_low)} y checkout ${fmt(pr.high_low.co_low)}% (${pr.high_low.n_low}).</p>` : ''}
    <p class="muted" style="font-size:.85rem">En el modelo pesa más cuanto más avanzada es la ronda y en sets o legs decisivos. <a href="#/como-funciona">Cómo se calcula</a>.</p></section>`;

  const keys = [...ROUND_ORDER, 'W'];
  const maxP = Math.max(...keys.map((k) => tp[k] || 0), 0.0001);
  const nextMatch = Object.values(ctx.bracket).filter((m) => (m.a === id || m.b === id) && !m.winner).sort((x, y) => ROUND_ORDER.indexOf(x.round) - ROUND_ORDER.indexOf(y.round))[0];
  const out = Object.values(ctx.bracket).find((m) => m.winner && (m.a === id || m.b === id) && m.winner !== id);
  const tournBlock = ctx.noData(id) ? `<section><h2>En este Mundial</h2>${out ? `<p>Eliminado en ${esc(ctx.cfg.rounds.find((r) => r.id === out.round).name.toLowerCase())}.</p>` : ''}<p class="muted">Sin datos: no se calculan sus probabilidades.</p>${nextMatch ? `<h3>Próximo partido</h3><div style="max-width:360px">${matchCard(ctx, nextMatch)}</div>` : ''}</section>` : `<section><h2>En este Mundial</h2>
    ${out ? `<p>Eliminado en ${esc(ctx.cfg.rounds.find((r) => r.id === out.round).name.toLowerCase())}.</p>` : ''}
    <p class="muted" style="font-size:.9rem">Probabilidad de llegar a cada ronda (${t.n.toLocaleString('es-ES')} simulaciones del cuadro).</p>
    <div class="round-probs-vals">${keys.map((k) => `<span>${pct(tp[k] || 0)}</span>`).join('')}</div>
    <div class="round-probs">${keys.map((k) => `<div style="height:${(100 * (tp[k] || 0) / maxP).toFixed(1)}%;${k === 'W' ? 'background:var(--brass)' : ''}"></div>`).join('')}</div>
    <div class="round-probs-labels">${keys.map((k) => `<span>${RLBL[k]}</span>`).join('')}</div>
    ${nextMatch ? `<h3>Próximo partido</h3><div style="max-width:360px">${matchCard(ctx, nextMatch)}</div>` : ''}</section>`;

  const wh = p.worlds_history || [];
  const histBlock = `<section><h2>Historial en el Mundial</h2>${wh.length ? `<div class="table-wrap"><table><thead><tr><th class="l">Edición</th><th class="l">Ronda alcanzada</th><th class="l">Partidos</th></tr></thead><tbody>
    ${wh.map((y) => `<tr><td class="l">${y.year}</td><td class="l">${esc(roundName(ctx, y.reached))}</td><td class="l" style="white-space:normal">${y.matches.map((m) => `${m.won ? 'Ganó' : 'Perdió'} ${m.score.join('-')} a ${esc(pname(ctx, m.opp))}${m.avg ? ` (${fmt(m.avg, 2)})` : ''}`).join('; ')}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">Sin partidos de Mundial en el histórico cargado.</p>'}</section>`;

  const form = (p.form?.last10 || []).map((r) => `<span class="tag ${r === 'W' ? 'played' : 'warn'}">${r === 'W' ? 'G' : 'P'}</span>`).join(' ');

  el.innerHTML = `<p class="muted"><a href="#/jugadores">Jugadores</a></p>
    <div class="player-head"><div class="avatar" aria-hidden="true">${esc(initials(p.name))}</div><h1 style="margin:0">${flag(p.country)} ${esc(p.name)}</h1></div>
    ${ctx.noData(id) ? `<p class="lede">${p.seed ? `Cabeza de serie ${p.seed}` : p.category === 'ranked' ? 'Sin cabeza de serie (ranking 33-64)' : 'Clasificado'}. Sin datos.</p>` : `<p class="lede">${[p.nickname ? `«${esc(p.nickname)}»` : '', p.seed ? `Cabeza de serie ${p.seed}` : p.category === 'ranked' ? 'Sin cabeza de serie (ranking 33-64)' : 'Clasificado', p.oom_rank ? `número ${p.oom_rank} del Order of Merit` : ''].filter(Boolean).join(', ')}. Nivel que usa el modelo: <b>${fmt(prof.avg, 1)}</b> de media${p.form?.trend_avg_3m != null ? `, tendencia ${signed(p.form.trend_avg_3m)} en los últimos 3 meses` : ''}.</p>`}
    ${form ? `<p>Forma reciente: ${form}</p>` : ''}
    ${ctx.noData(id) ? '' : pctlChips(ctx, id, tp)}
    ${statsGrid}
    ${ctx.noData(id) || out ? '' : pathBlock(ctx, id, tp)}
    <div class="two-col">${tournBlock}${ctx.noData(id) ? '' : pressureBlock}</div>
    ${sessionBlock(ctx, p)}
    <section><h2>Evolución</h2><div class="chart-box"><canvas id="chart" aria-label="Media y checkout por mes"></canvas></div><p id="chart-note" class="muted" style="font-size:.85rem"></p></section>
    ${histBlock}
    <section><h2>Últimos partidos</h2><div id="recent"><p class="muted">Cargando…</p></div></section>
    <p><a href="#/cara-a-cara/${esc(id)}">Comparar con otro jugador</a></p>`;

  drawChart(el, p);
  try {
    const r = await fetch(`data/player_matches/${encodeURIComponent(id)}.json`, { cache: 'no-cache' });
    const data = r.ok ? await r.json() : { matches: [] };
    const box = el.querySelector('#recent');
    if (!box) return;
    box.innerHTML = data.matches.length ? `<div class="table-wrap"><table><thead><tr><th class="l">Fecha</th><th class="l">Torneo</th><th class="l">Ronda</th><th class="l">Rival</th><th>Resultado</th><th>Media</th><th>Checkout</th><th>180s</th></tr></thead><tbody>
      ${data.matches.slice(0, 60).map((m) => `<tr><td class="l">${m.date}</td><td class="l">${esc(m.event || '')}</td><td class="l">${esc(m.round || '')}</td><td class="l">${esc(pname(ctx, m.opp))}</td><td><span class="tag ${m.won ? 'played' : 'warn'}">${m.score.join('-')}</span></td><td>${fmt(m.stats.avg, 2)}</td><td>${fmt(m.stats.checkout_pct)}</td><td>${m.stats.s180 ?? '—'}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">No hay partidos en el histórico cargado.</p>';
  } catch { /* sin conexión: se deja el aviso */ }
}

function roundName(ctx, r) {
  if (r === 'Campeón') return 'Campeón';
  return ctx.cfg.rounds.find((x) => x.id === r)?.name || r || '—';
}

function drawChart(el, p) {
  const note = el.querySelector('#chart-note');
  const series = (p.series || []).filter((x) => x.avg);
  if (series.length < 2 || !window.Chart) {
    el.querySelector('.chart-box').style.display = 'none';
    note.textContent = series.length < 2 ? 'Hacen falta al menos dos meses con partidos para dibujar la evolución.' : 'No se ha podido cargar la librería de gráficas.';
    return;
  }
  const css = getComputedStyle(document.documentElement);
  const c = (v) => css.getPropertyValue(v).trim();
  new window.Chart(el.querySelector('#chart'), {
    type: 'line',
    data: {
      labels: series.map((x) => x.month),
      datasets: [
        { label: 'Media', data: series.map((x) => x.avg), borderColor: c('--green'), backgroundColor: c('--green'), yAxisID: 'y', tension: 0.25, pointRadius: 2 },
        { label: 'Checkout %', data: series.map((x) => x.co_pct), borderColor: c('--red'), backgroundColor: c('--red'), yAxisID: 'y2', tension: 0.25, pointRadius: 2 },
      ],
    },
    options: {
      maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { labels: { color: c('--ink') } } },
      scales: {
        x: { ticks: { color: c('--muted'), maxRotation: 0, autoSkip: true }, grid: { color: c('--line') } },
        y: { position: 'left', ticks: { color: c('--muted') }, grid: { color: c('--line') }, title: { display: true, text: 'Media', color: c('--muted') } },
        y2: { position: 'right', ticks: { color: c('--muted') }, grid: { display: false }, title: { display: true, text: 'Checkout %', color: c('--muted') } },
      },
    },
  });
}

function pctlChips(ctx, id, tp) {
  const pool = ctx.players.filter((p) => !ctx.noData(p.id));
  const t = ctx.tournament();
  const p = ctx.byId[id];
  const chips = [
    ['Nivel', percentile(pool.map((x) => ctx.prof(x.id).avg), ctx.prof(id).avg)],
    ['Media en el Mundial', percentile(pool.map((x) => x.stats?.avg?.worlds), p.stats?.avg?.worlds)],
    ['Presión', percentile(pool.map((x) => x.pressure?.index ?? 0), p.pressure?.index ?? 0)],
    ['Opciones de título', percentile(pool.map((x) => t.players[x.id]?.W ?? 0), tp.W ?? 0)],
  ].filter(([, v]) => v != null);
  return `<div class="pctl" aria-label="Posición frente a los jugadores con datos">${chips.map(([k, v]) =>
    `<span>${k}: mejor que el <b>${v}%</b></span>`).join('')}</div>`;
}

function pathBlock(ctx, id, tp) {
  const t = ctx.tournament();
  const RN = { R1: '1.ª ronda', R2: '2.ª ronda', R3: '3.ª ronda', R4: '4.ª ronda', QF: 'Cuartos', SF: 'Semifinal', F: 'Final' };
  let cur = Object.values(ctx.bracket).find((m) => m.round === 'R1' && (m.a === id || m.b === id));
  if (!cur) return '';
  const steps = [];
  const opp0 = cur.a === id ? cur.b : cur.a;
  steps.push({ r: 'R1', opp: [[opp0, 1]], reach: 1, mid: cur.id });
  for (;;) {
    const nxt = Object.values(ctx.bracket).find((x) => x.from && x.from.includes(cur.id));
    if (!nxt) break;
    const other = nxt.from[0] === cur.id ? nxt.from[1] : nxt.from[0];
    const sub = ctx.subtree(other);
    const occ = Object.entries(t.matches[nxt.id] || {}).filter(([o]) => sub.has(o));
    const tot = occ.reduce((a, [, v]) => a + v, 0) || 1;
    steps.push({ r: nxt.round, opp: occ.map(([o, v]) => [o, v / tot]).slice(0, 2), reach: tp[nxt.round] || 0, mid: nxt.id });
    cur = nxt;
  }
  return `<section class="panel" style="margin-top:1.5rem"><h2>Camino al título</h2>
    <p class="muted" style="font-size:.9rem;margin-top:-.2rem">Rival más probable en cada ronda y probabilidad de llegar a ella.</p>
    <div class="path">${steps.map((st) => `<a class="path-step" href="#/partido/${esc(st.mid)}" style="text-decoration:none">
      <span class="r">${RN[st.r]}</span>
      <span class="who">${st.opp.length ? `${esc(pname(ctx, st.opp[0][0]))}${st.r !== 'R1' && !ctx.noData(st.opp[0][0]) ? ` <small>${pct(st.opp[0][1])} de que sea él${st.opp[1] ? `; si no, ${esc(pname(ctx, st.opp[1][0]))}` : ''}</small>` : ''}` : 'Por decidir'}</span>
      <span class="p">${pct(st.reach)}</span></a>`).join('')}
      <div class="path-step"><span class="r" style="color:var(--brass)">Campeón</span><span class="who"></span><span class="p" style="color:var(--brass)">${pct(tp.W || 0, 1)}</span></div>
    </div></section>`;
}

function sessionBlock(ctx, p) {
  const ses = p.stats?.session;
  if (!ses) return '';
  const cell = (k, lbl) => `<div><b>${ses[k]?.avg != null ? fmt(ses[k].avg, 2) : '—'}</b><span>${lbl}, ${ses[k]?.n || 0} partido${ses[k]?.n === 1 ? '' : 's'}</span></div>`;
  const e = ses.tarde?.effect || 0;
  const txt = !(ses.tarde?.n && ses.noche?.n)
    ? 'Solo ha jugado en una de las dos sesiones, así que todavía no se le aplica ningún ajuste.'
    : Math.abs(e) < 0.05 ? 'Rinde prácticamente igual por la tarde que por la noche.'
      : `Rinde mejor por la ${e > 0 ? 'tarde' : 'noche'}: el modelo le suma ${fmt(Math.abs(e), 2)} puntos de nivel en esa sesión y se los resta en la otra (peso ${pct(ses.weight || 0)} por los pocos partidos).`;
  return `<section class="panel" style="margin-top:1.5rem"><h2>Rendimiento por horario en este Mundial</h2>
    <div class="stat-grid" style="margin:.4rem 0 .6rem">${cell('tarde', 'Media por la tarde (12:30 en Londres)')}${cell('noche', 'Media por la noche (19:00 en Londres)')}</div>
    <p style="margin:0">${txt}${ctx.cfg.model.session_factor ? '' : ' El interruptor «Horario» está apagado, así que ahora mismo no se usa.'}</p></section>`;
}
