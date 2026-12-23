import { esc, fmt, pct } from '../ui.js';

export default function about(el, ctx) {
  const m = ctx.cfg.model;
  const bt = ctx.backtest;
  const meta = ctx.meta || {};
  const counts = ctx.players.reduce((o, p) => ((o[p.data_quality] = (o[p.data_quality] || 0) + 1), o), {});
  const btBlock = bt && bt.status === 'ok' ? `<div class="table-wrap"><table><thead><tr><th class="l">Mundial</th><th>Partidos</th><th>Brier con presión</th><th>Brier sin</th><th>Log-loss con</th><th>Log-loss sin</th><th>Acierto con</th><th>Acierto sin</th></tr></thead><tbody>
      ${[...bt.years, { year: 'Total', ...bt.overall }].map((y) => `<tr><td class="l">${y.year}</td><td>${y.with.n}</td><td>${fmt(y.with.brier, 4)}</td><td>${fmt(y.without.brier, 4)}</td><td>${fmt(y.with.logloss, 4)}</td><td>${fmt(y.without.logloss, 4)}</td><td>${pct(y.with.accuracy, 1)}</td><td>${pct(y.without.accuracy, 1)}</td></tr>`).join('')}
    </tbody></table></div><p class="muted">${esc(bt.note)} ${bt.overall.with.brier < bt.overall.without.brier ? 'Con estos datos, el factor presión mejora el modelo.' : 'Con estos datos, el factor presión no mejora el modelo: conviene revisar su peso en config.json.'}</p>`
    : `<p class="muted">${esc(bt?.note || 'El backtest aún no se ha ejecutado.')}</p>`;

  el.innerHTML = `<div class="prose">
    <h1>Cómo funciona</h1>
    <p class="lede">Todo el cálculo es transparente: el modelo está en <code>js/model.js</code> y los parámetros en <code>data/config.json</code>. La web y el precálculo automático usan exactamente el mismo código.</p>

    <h2>El formato de esta edición</h2>
    <p>${esc(ctx.cfg.name)}, ${esc(ctx.cfg.venue)}. ${ctx.cfg.field.players} jugadores, todos desde la primera ronda: ${ctx.cfg.field.seeds} cabezas de serie contra clasificados, y los jugadores del ranking ${esc(ctx.cfg.field.ranked_unseeded)} contra el resto de clasificados en la otra mitad de cada sección.</p>
    <ul>${ctx.cfg.rounds.map((r) => `<li>${esc(r.name)}: al mejor de ${r.best_of_sets} sets (primero a ${(r.best_of_sets + 1) / 2}).</li>`).join('')}</ul>
    <p>Cada set es al mejor de ${ctx.cfg.set.best_of_legs} legs. El saque se alterna leg a leg y set a set; el primer saque del partido se decide con el bull, que el modelo trata como 50/50. ${esc(ctx.cfg.deciding_set.note)}</p>

    <h2>1. Nivel de cada jugador</h2>
    <p>Partimos de la media de 3 dardos <b>ponderada por recencia</b>: cada partido pesa la mitad cada ${ctx.cfg.history.recency_half_life_days} días, con un suelo del ${pct(ctx.cfg.history.recency_floor_weight)} para que los años antiguos cuenten algo pero poco. A eso se suma la forma (${m.form_weight} × la diferencia entre la media de los últimos 3 meses y la de 12 meses) y el checkout: cada punto de checkout por encima de ${m.checkout_ref}% vale ${m.checkout_weight} puntos de media. Si un jugador no tiene datos, se estima su nivel por su cabeza de serie (de ${m.priors.seed_top_avg} para el 1 a ${m.priors.seed_bottom_avg} para el 32), ${m.priors.ranked_avg} para el ranking 33-64 y ${m.priors.qualifier_avg} para clasificados.</p>

    <h2>2. Probabilidad de ganar un leg</h2>
    <p>Quien saca tiene ventaja, y esa ventaja crece con el nivel: entre jugadores de 85 de media el que saca gana alrededor del ${pct(m.base_hold_at_85)} de los legs, y sube ${fmt(100 * m.base_hold_slope, 2)} puntos por cada punto de media. Sobre esa base (en escala logística) se suma ${m.beta_avg} por cada punto de diferencia de nivel entre los dos jugadores.</p>
    <p>Además, cada partido tiene su <b>forma del día</b>: el nivel de cada jugador oscila con una desviación de ${m.day_sd} puntos. Sin esto el modelo sería demasiado seguro con los favoritos; con ello las sorpresas tienen la frecuencia que se ve en la realidad.</p>

    <h2>3. Del leg al partido</h2>
    <p>La probabilidad de ganar el partido se calcula <b>exactamente</b> recorriendo todos los marcadores posibles (legs → sets → partido) respetando el saque, el formato de la ronda y la regla del set decisivo, e integrando la forma del día. Para los mercados se simula el partido leg a leg ${m.simulations.toLocaleString('es-ES')} veces; la web muestra las dos cifras para que veas que cuadran.</p>
    <ul>
      <li><b>Ganador, resultado exacto, total de sets, hándicap, total de legs, primer set y primer leg</b>: salen directamente de las simulaciones.</li>
      <li><b>180s</b>: en cada simulación, los 180s de cada jugador siguen una binomial negativa con media = legs jugados × sus 180s por leg (dispersión ${m.s180_dispersion}). De ahí el total, cada jugador y quién hace más.</li>
      <li><b>Checkouts y salidas por jugador</b> (salida de 100+, salida más alta por rangos): en cada leg ganado se sortea el cierre según la frecuencia del jugador de cierres de 100+, de 170 y en bull (ajustadas hacia la media del circuito si tiene pocos legs). Así salen la probabilidad de 100+, de 170, de bull y los rangos del cierre más alto.</li>
      <li><b>Nueve dardos</b>: probabilidad por leg ajustada por nivel y por sus nueve dardos históricos, multiplicada por los legs que se juegan.</li>
      <li><b>Media de cada jugador</b>: normal centrada en su nivel, con una dispersión que baja cuantos más legs tiene el partido.</li>
    </ul>
    <p>La <b>cuota justa</b> es 1 / probabilidad, sin margen. Si metes tus cuotas en <code>data/odds.json</code> se calcula la probabilidad implícita y el valor esperado (probabilidad × cuota − 1), y se marca en latón lo que supere el ${pct(m.value_threshold_ev)}.</p>

    <h2>4. El índice de presión</h2>
    <p>Mide si un jugador rinde por encima o por debajo de su propio nivel cuando el partido importa. Se expresa en <b>puntos de probabilidad de ganar un leg</b>: +2 significa que en esos momentos gana un 2% más de legs de lo esperado. Se combinan siete componentes, cada uno comparando al jugador consigo mismo (con su nivel de los 365 días anteriores, para no confundir mejora con presión):</p>
    <ul>
      <li>Torneos grandes televisados (Mundial, Matchplay, Grand Prix, Grand Slam, Players Championship Finals, Premier League, Masters, UK Open) frente a Players Championships: peso 25%.</li>
      <li>Set o leg decisivo: victorias reales frente a esperadas: 20%.</li>
      <li>Rondas finales frente a primeras rondas: 15%.</li>
      <li>Dardos de partido: conversión frente a su checkout normal: 15%.</li>
      <li>Rivales del top 16 frente al resto: 10%.</li>
      <li>Alexandra Palace (Mundial) frente al resto del calendario: 10%.</li>
      <li>Remontadas y ventajas perdidas: 5%.</li>
    </ul>
    <p>Para que nadie tenga un índice extremo con pocos partidos, el valor se multiplica por n / (n + ${m.pressure_shrinkage_k}), donde n son sus partidos de presión alta, y se limita a ±5. En la simulación pesa según la ronda (de ${m.pressure_weight_by_round.R1} en primera ronda a ${m.pressure_weight_by_round.F} en la final) y se multiplica por ${m.pressure_decider_multiplier} en el set decisivo y en los legs que deciden un set. Con el interruptor de arriba puedes activarlo y ver cuánto cambian las predicciones. Viene <b>desactivado</b> porque en el backtest no mejora el modelo (ver más abajo).</p>

    <h2>4 bis. Factor horario (tarde o noche)</h2>
    <p>Algunos jugadores rinden mejor en la sesión de tarde (12:30 en Londres) y otros en la de noche (19:00). El histórico de Wikipedia no trae horas, así que el efecto se calcula solo con los partidos de este Mundial, cuya hora sí da Flashscore. Para cada jugador que haya jugado en las dos sesiones: efecto = peso × (media de tarde − media de noche) / 2, donde el peso es n / (n + ${m.session_shrinkage_k ?? 3}) con n el número efectivo de partidos, y con un tope de ±2 puntos de nivel. Se suma en una sesión y se resta en la otra, y mueve tanto la probabilidad de ganar como la media esperada. Hasta que un jugador no juega en las dos sesiones, su ajuste es 0. Como no hay histórico para validarlo con el backtest, se puede apagar con el interruptor «Horario».</p>

    <h2>5. El torneo completo</h2>
    <p>Se simula el cuadro ${m.tournament_simulations.toLocaleString('es-ES')} veces. Los partidos ya jugados usan el resultado real de <code>results.json</code> y solo se simula lo que falta. De ahí sale la probabilidad de cada jugador de llegar a cada ronda y de ganar el Mundial, y los rivales más probables de cada cruce aún no decidido.</p>

    <h2>5 bis. Cómo va el modelo en este Mundial</h2>
    <p>La página <a href="#/mundial">Mundial</a> evalúa cada partido ya jugado con una foto de los jugadores tomada el 11 de diciembre, antes del primer dardo (<code>data/players_pre.json</code>), sin factor presión ni horario. Así el acierto, el Brier y la tabla de «¿se cumplen las probabilidades?» miden lo que el modelo sabía de verdad antes de cada partido. También recoge las mayores sorpresas, los líderes en media y 180s, la comparación tarde/noche y el balance del criterio «gana el que tiene datos».</p>

    <h2>6. ¿Funciona? Backtest</h2>
    <p>Para cada Mundial anterior se reconstruyen las estadísticas con los partidos jugados <i>antes</i> de ese Mundial y se predice cada partido, con y sin factor presión. Brier y log-loss: cuanto más bajos, mejor.</p>
    ${btBlock}

    ${m.calibration ? `<h3>Calibración (${esc(m.calibration.date)})</h3>
    <p>${esc(m.calibration.method)}</p>
    <div class="table-wrap" style="max-width:520px"><table><thead><tr><th class="l"></th><th>Log-loss</th><th>Brier</th><th>Acierto</th></tr></thead><tbody>
      <tr><td class="l">Antes</td><td>${fmt(m.calibration.before.logloss, 4)}</td><td>${fmt(m.calibration.before.brier, 4)}</td><td>${pct(m.calibration.before.accuracy, 1)}</td></tr>
      <tr><td class="l">Después</td><td><b>${fmt(m.calibration.after.logloss, 4)}</b></td><td><b>${fmt(m.calibration.after.brier, 4)}</b></td><td><b>${pct(m.calibration.after.accuracy, 1)}</b></td></tr>
    </tbody></table></div>
    <ul>${m.calibration.findings.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}

    <h2>Datos y fuentes</h2>
    <p>Estado de los datos de jugadores: ${Object.entries(counts).map(([k, v]) => `${v} con «${esc(k)}»`).join(', ')}. Partidos en el histórico: ${ctx.playersJson.n_matches_history ?? '—'}.</p>
    <ul>
      <li>Cuadro: sorteo oficial de la PDC del 30 de noviembre de 2026 (<code>manual/draw_2026-27.csv</code>).</li>
      <li>Resultados del Mundial en curso, varias veces al día con GitHub Actions, por orden: Flashscore (resultado, media y 180s de cada partido), Wikipedia y un CSV manual. Si todas fallan no se toca nada; también se pueden corregir a mano en <code>data/results.json</code>.</li>
      <li>Histórico: cuadros con marcador y media de cada jugador de Wikipedia (licencia CC BY-SA): todos los Mundiales desde 2008 y, desde 2015, los majors televisados, el European Tour y las World Series. Más los CSV propios de <code>manual/matches/</code>. Los Players Championships de suelo no tienen cuadros públicos reutilizables. Siempre se respeta robots.txt, con pausas entre peticiones y caché.</li>
    </ul>
    ${meta.results_status ? `<p class="muted">Última comprobación de resultados: ${esc(meta.results_check_utc)}. ${esc(meta.results_status)}</p>` : ''}
    <div class="notice">Son estimaciones de un modelo, no garantías. Los dardos tienen mucha varianza: un favorito del 80% pierde uno de cada cinco partidos.</div>
  </div>`;
}
