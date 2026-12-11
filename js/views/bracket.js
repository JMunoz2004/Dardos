import { esc, matchCard, madridDate } from '../ui.js';
import { ROUND_ORDER } from '../model.js';

const DAY_FMT = new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'short' });
const TIME_FMT = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const dayLabel = (d) => cap(DAY_FMT.format(new Date(d + 'T12:00:00Z')));

export default function bracket(el, ctx, params) {
  const wide = matchMedia('(min-width: 900px)').matches;
  let current = params[0] || (wide ? 'todo' : firstOpenRound(ctx));
  let day = params[0] === 'dia' ? params[1] : null;
  const rounds = ctx.cfg.rounds;
  const played = Object.values(ctx.bracket).filter((m) => m.winner).length;

  // Días con partidos (hora de España)
  const byDay = new Map();
  for (const m of Object.values(ctx.bracket)) {
    if (!m.scheduled_utc) continue;
    const d = madridDate(new Date(m.scheduled_utc));
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(m);
  }
  const days = [...byDay.keys()].sort();
  const defaultDay = () => {
    const today = madridDate();
    return days.includes(today) ? today : days.find((d) => d > today) || days[days.length - 1];
  };

  const draw = () => {
    const chips = [['dia', 'Por día'], ['todo', 'Todo el cuadro'], ...rounds.map((r) => [r.id, r.short === 'F' ? 'Final' : r.short === 'SF' ? 'Semis' : r.short === 'QF' ? 'Cuartos' : r.short])]
      .map(([id, lbl]) => `<button type="button" data-r="${id}" aria-pressed="${id === current}">${lbl}</button>`).join('');
    let body;
    if (current === 'dia') {
      if (!day || !byDay.has(day)) day = defaultDay();
      const i = days.indexOf(day);
      const ms = (byDay.get(day) || []).slice().sort((x, y) => x.scheduled_utc.localeCompare(y.scheduled_utc) || (x.session_order || 9) - (y.session_order || 9));
      const sessions = [];
      for (const m of ms) {
        let s = sessions.find((x) => x.t === m.scheduled_utc);
        if (!s) { s = { t: m.scheduled_utc, list: [] }; sessions.push(s); }
        s.list.push(m);
      }
      const later = rounds.filter((r) => r.dates && r.dates[0] > (days[days.length - 1] || ''));
      body = `<div class="controls day-picker">
          <button class="btn" type="button" data-step="-1" ${i <= 0 ? 'disabled' : ''} aria-label="Día anterior">‹</button>
          <select id="day" aria-label="Elegir día">${days.map((d) => `<option value="${d}" ${d === day ? 'selected' : ''}>${esc(dayLabel(d))} (${byDay.get(d).length})</option>`).join('')}</select>
          <button class="btn" type="button" data-step="1" ${i >= days.length - 1 ? 'disabled' : ''} aria-label="Día siguiente">›</button>
        </div>
        ${days.length ? sessions.map((s) => {
          const h = new Date(s.t).getUTCHours();
          return `<div class="session-title"><h3>${h < 15 ? 'Sesión de tarde' : 'Sesión de noche'}, ${esc(TIME_FMT.format(new Date(s.t)))}</h3><small class="muted">${s.list.length} partidos</small></div>
            <div class="grid">${s.list.map((m) => matchCard(ctx, m, { showWhen: false })).join('')}</div>`;
        }).join('') : '<p class="muted">Todavía no hay partidos con horario.</p>'}
        ${later.length ? `<p class="muted" style="font-size:.88rem;margin-top:1.2rem">El horario de ${later.map((r) => r.name.toLowerCase()).join(', ')} se publica según avanza el torneo; aparecerán aquí en cuanto se conozca.</p>` : ''}`;
    } else if (current === 'todo') {
      body = `<div class="bracket">${rounds.map((r) => `<div class="col"><h3>${esc(r.name)}</h3>${byRound(ctx, r.id).map((m) => matchCard(ctx, m, { showWhen: false })).join('')}</div>`).join('')}</div>`;
    } else {
      const r = rounds.find((x) => x.id === current);
      const ms = byRound(ctx, current);
      const per = ms.length / 4;
      body = `<p class="muted">${esc(r.name)}: al mejor de ${r.best_of_sets} sets. Del ${fmtDate(r.dates[0])} al ${fmtDate(r.dates[1])}.</p>` +
        (per >= 1 ? [1, 2, 3, 4].map((q) => `<h3>Cuarto ${q} del cuadro</h3><div class="grid">${ms.slice((q - 1) * per, q * per).map((m) => matchCard(ctx, m)).join('')}</div>`).join('')
          : `<div class="grid">${ms.map((m) => matchCard(ctx, m)).join('')}</div>`);
    }
    el.innerHTML = `<h1>Cuadro</h1>
      <p class="lede">${played ? `${played} de 127 partidos jugados.` : 'Aún no se ha jugado ningún partido.'} Elige una ronda o un día. Los partidos jugados muestran el resultado real; en los pendientes ves la probabilidad de cada jugador o, si el cruce no está decidido, los rivales más probables.</p>
      <div class="chips" role="group" aria-label="Elegir ronda o día">${chips}</div>
      <div style="margin-top:1rem">${body}</div>`;
    el.querySelectorAll('.chips button').forEach((b) => b.addEventListener('click', () => {
      current = b.dataset.r;
      history.replaceState(null, '', current === 'dia' ? `#/cuadro/dia/${day || defaultDay()}` : `#/cuadro/${current}`);
      draw();
    }));
    const setDay = (d) => { day = d; history.replaceState(null, '', `#/cuadro/dia/${day}`); draw(); };
    el.querySelector('#day')?.addEventListener('change', (e) => setDay(e.target.value));
    el.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
      const j = days.indexOf(day) + Number(b.dataset.step);
      if (days[j]) setDay(days[j]);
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
