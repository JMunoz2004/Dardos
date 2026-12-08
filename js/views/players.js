import { esc, pct, fmt, flag, sortableTable, signed, chartTheme } from '../ui.js';

export default function players(el, ctx) {
  const t = ctx.tournament();
  const rows = ctx.players.map((p) => {
    const s = p.stats || {};
    const a = s.avg || {};
    return {
      id: p.id, name: p.name, country: p.country || '', seed: p.seed, oom: p.oom_rank,
      avg: a.weighted ?? a.all, m3: a.m3, m12: a.m12, worlds: a.worlds, sets: a.sets,
      f9: s.first9, co: s.checkout_pct, dbl: s.doubles_pct, s180: s.per_leg?.s180, hold: s.hold_pct, brk: s.break_pct,
      pi: p.pressure?.index ?? 0, pin: p.pressure?.n_high ?? 0,
      win: ctx.noData(p.id) ? null : t.players[p.id]?.W ?? 0, qf: ctx.noData(p.id) ? null : t.players[p.id]?.QF ?? 0,
      eff: ctx.noData(p.id) ? null : ctx.prof(p.id).avg,
      dq: p.data_quality,
    };
  });
  const n = (k, d = 1) => ({ key: k, label: '', fmt: (r) => fmt(r[k], d) });
  const cols = [
    { key: 'name', label: 'Jugador', cls: 'l sticky-col', fmt: (r) => `${r.seed ? `<span class="seed">(${r.seed})</span>` : ''}${flag(r.country)} <a href="#/jugador/${esc(r.id)}">${esc(r.name)}</a>` },
    { key: 'oom', label: 'Ranking', fmt: (r) => r.oom ?? '—' },
    { ...n('eff'), label: 'Nivel modelo', title: 'Media efectiva que usa el modelo (ponderada por recencia y forma, o estimación si no hay datos)' },
    { ...n('m3'), label: 'Media 3 m' },
    { ...n('m12'), label: 'Media 12 m' },
    { ...n('worlds'), label: 'Mundial' },
    { ...n('sets'), label: 'Sets' },
    { ...n('f9'), label: '9 primeros' },
    { ...n('co'), label: 'Checkout %' },
    { ...n('s180', 2), label: '180/leg' },
    { ...n('hold'), label: 'Hold %' },
    { ...n('brk'), label: 'Break %' },
    { key: 'pi', label: 'Presión', title: 'Índice de presión en puntos de probabilidad de ganar un leg', fmt: (r) => `<span class="${r.pi > 0.002 ? 'pa' : r.pi < -0.002 ? 'pb' : ''}">${signed(100 * r.pi, 1)}</span> <small>n=${r.pin}</small>` },
    { key: 'qf', label: 'Cuartos', fmt: (r) => (r.qf == null ? '—' : pct(r.qf)) },
    { key: 'win', label: 'Título', fmt: (r) => (r.win == null ? '—' : `<b>${pct(r.win, 1)}</b>`) },
    { key: 'dq', label: 'Datos', fmt: (r) => `<span class="tag ${r.dq === 'sin datos' ? 'warn' : ''}">${esc(r.dq)}</span>` },
  ];
  el.innerHTML = `<h1>Jugadores</h1>
    <p class="lede">Los 128 jugadores del Mundial. Ordena por cualquier estadística, incluido el índice de presión.</p>
    <section class="panel" style="margin:1rem 0">
      <h2>Nivel frente a presión</h2>
      <p class="muted" style="font-size:.9rem;margin-top:-.2rem">Cada punto es un jugador con datos: a la derecha, más nivel; arriba, rinde mejor cuando aprieta. El tamaño es su probabilidad de título. Verde, cabezas de serie.</p>
      <div class="chart-lg"><canvas id="scatter" aria-label="Nivel frente a índice de presión de cada jugador"></canvas></div>
    </section>
    <div class="controls"><input type="search" id="q" placeholder="Buscar por nombre o país (ENG, NED…)" aria-label="Buscar jugador">
      <select id="dq" aria-label="Calidad de datos"><option value="">Todos</option><option value="con">Con estadísticas</option><option value="sin">Sin datos</option></select></div>
    <div id="tbl"></div>`;
  const tbl = sortableTable(el.querySelector('#tbl'), cols, rows, { onRow: (r) => `#/jugador/${r.id}`, initial: { key: 'win', dir: -1 } });
  const apply = () => {
    const q = el.querySelector('#q').value.trim().toLowerCase();
    const dq = el.querySelector('#dq').value;
    tbl.update(rows.filter((r) => (!q || r.name.toLowerCase().includes(q) || r.country.toLowerCase() === q)
      && (!dq || (dq === 'sin') === (r.dq === 'sin datos'))));
  };
  el.querySelectorAll('#q, #dq').forEach((i) => i.addEventListener('input', apply));
  const charts = [];
  const cv = el.querySelector('#scatter');
  if (cv && window.Chart) {
    const c = chartTheme();
    const pts = rows.filter((r) => r.dq !== 'sin datos' && r.eff != null);
    const mk = (list) => list.map((r) => ({ x: +r.eff.toFixed(2), y: +(100 * r.pi).toFixed(2), r: 3 + Math.sqrt(r.win || 0) * 28, name: r.name, id: r.id }));
    charts.push(new window.Chart(cv, {
      type: 'bubble',
      data: { datasets: [
        { label: 'Cabezas de serie', data: mk(pts.filter((r) => r.seed)), backgroundColor: c.green + 'cc', borderColor: c.green },
        { label: 'Resto', data: mk(pts.filter((r) => !r.seed)), backgroundColor: c.muted + '88', borderColor: c.muted },
      ] },
      options: {
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { color: c.ink, usePointStyle: true } },
          tooltip: { callbacks: { label: (it) => `${it.raw.name}: nivel ${it.raw.x}, presión ${it.raw.y > 0 ? '+' : ''}${it.raw.y}` } } },
        scales: {
          x: { title: { display: true, text: 'Nivel (media efectiva)', color: c.muted }, ticks: { color: c.muted }, grid: { color: c.line } },
          y: { title: { display: true, text: 'Índice de presión', color: c.muted }, ticks: { color: c.muted }, grid: { color: c.line } },
        },
        onClick: (_, els) => { const e = els[0]; if (e) location.hash = `#/jugador/${cv.__data[e.datasetIndex][e.index]}`; },
      },
    }));
    cv.__data = [mk(pts.filter((r) => r.seed)).map((x) => x.id), mk(pts.filter((r) => !r.seed)).map((x) => x.id)];
  } else if (cv) cv.closest('section').style.display = 'none';
  return { destroy() { charts.forEach((ch) => ch.destroy()); } };
}
