import { esc, matchCard } from '../ui.js';
import { ROUND_ORDER } from '../model.js';

export default function bracket(el, ctx, [sel]) {
  const wide = matchMedia('(min-width: 900px)').matches;
  let current = sel || (wide ? 'todo' : firstOpenRound(ctx));
  const rounds = ctx.cfg.rounds;
  const played = Object.values(ctx.bracket).filter((m) => m.winner).length;

  const draw = () => {
    const chips = [['todo', 'Todo el cuadro'], ...rounds.map((r) => [r.id, r.short === 'F' ? 'Final' : r.short === 'SF' ? 'Semis' : r.short === 'QF' ? 'Cuartos' : r.short])]
      .map(([id, lbl]) => `<button type="button" data-r="${id}" aria-pressed="${id === current}">${lbl}</button>`).join('');
    let body;
    if (current === 'todo') {
      body = `<div class="bracket">${rounds.map((r) => `<div class="col"><h3>${esc(r.name)}</h3>${byRound(ctx, r.id).map((m) => matchCard(ctx, m, { showWhen: false })).join('')}</div>`).join('')}</div>`;
    } else {
      const r = rounds.find((x) => x.id === current);
      const qs = [1, 2, 3, 4];
      const ms = byRound(ctx, current);
      const per = ms.length / 4;
      body = `<p class="muted">${esc(r.name)}: al mejor de ${r.best_of_sets} sets. Del ${fmtDate(r.dates[0])} al ${fmtDate(r.dates[1])}.</p>` +
        (per >= 1 ? qs.map((q) => `<h3>Cuarto ${q} del cuadro</h3><div class="grid">${ms.slice((q - 1) * per, q * per).map((m) => matchCard(ctx, m)).join('')}</div>`).join('')
          : `<div class="grid">${ms.map((m) => matchCard(ctx, m)).join('')}</div>`);
    }
    el.innerHTML = `<h1>Cuadro</h1>
      <p class="lede">${played ? `${played} de 127 partidos jugados.` : 'Aún no se ha jugado ningún partido.'} Los partidos jugados muestran el resultado real; en los pendientes ves la probabilidad de cada jugador o, si el cruce no está decidido, los rivales más probables. Pulsa un partido para ver todas sus predicciones.</p>
      <div class="chips" role="group" aria-label="Elegir ronda">${chips}</div>
      <div style="margin-top:1rem">${body}</div>`;
    el.querySelectorAll('.chips button').forEach((b) => b.addEventListener('click', () => {
      current = b.dataset.r;
      history.replaceState(null, '', `#/cuadro/${current}`);
      draw();
    }));
  };
  draw();
}

function byRound(ctx, rid) {
  return Object.values(ctx.bracket).filter((m) => m.round === rid).sort((x, y) => x.id.localeCompare(y.id));
}
function firstOpenRound(ctx) {
  for (const r of ROUND_ORDER) if (Object.values(ctx.bracket).some((m) => m.round === r && !m.winner)) return r;
  return 'F';
}
const fmtDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
