// Arranque: carga los JSON del repo, prepara el contexto compartido y enruta por hash.
import { buildProfiles, resolveBracket, simulateMatch, simulateTournament, unknownProfile, sessionOf } from './model.js';
import { marketRows } from './markets.js';
import { esc, setActiveTab } from './ui.js';
import home from './views/home.js';
import bracket from './views/bracket.js';
import round1 from './views/round1.js';
import players from './views/players.js';
import player from './views/player.js';
import h2h from './views/h2h.js';
import match from './views/match.js';
import about from './views/about.js';
import mundial from './views/mundial.js';

const ROUTES = { '': home, cuadro: bracket, 'primera-ronda': round1, jugadores: players, jugador: player,
  'cara-a-cara': h2h, partido: match, 'como-funciona': about, mundial };

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* almacenamiento no disponible */ } },
};

async function getJSON(path, fallback) {
  try {
    const r = await fetch(`data/${path}`, { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } catch (e) {
    if (fallback !== undefined) return fallback;
    throw new Error(`No se pudo cargar data/${path}`);
  }
}

async function load() {
  const [cfg, playersJson, draw, results, oddsJson, predictions, h2hJson, backtest, meta] = await Promise.all([
    getJSON('config.json'), getJSON('players.json'), getJSON('draw.json'),
    getJSON('results.json', { results: {} }), getJSON('odds.json', { matches: {}, outright: {} }),
    getJSON('predictions.json', null), getJSON('h2h.json', {}), getJSON('backtest.json', null), getJSON('meta.json', {}),
  ]);
  const schedule = (await getJSON('schedule.json', { matches: {} })).matches || {};
  const tournamentStats = await getJSON('tournament_stats.json', null);
  for (const m of draw.matches) if (!m.scheduled_utc && schedule[m.id]) m.scheduled_utc = schedule[m.id];
  const sessionDefault = !!cfg.model.session_factor;
  cfg.model.session_factor = store.get('oche-session', sessionDefault ? '1' : '0') === '1';
  const byId = Object.fromEntries(playersJson.players.map((p) => [p.id, p]));
  for (const [id, p] of Object.entries(draw.players)) if (!byId[id]) byId[id] = { id, name: p.name, seed: p.seed, category: p.category };
  const profiles = buildProfiles(playersJson, cfg);
  const br = resolveBracket(draw, results);
  // Las predicciones precalculadas solo valen si se hicieron con estos mismos resultados
  const resultsKey = Object.entries(results.results || {}).map(([k, r]) => `${k}:${(r.score || []).join('-')}`).sort().join(',');
  const predFresh = !!predictions && (predictions.results_key ?? '') === resultsKey;
  // las precalculadas valen si el interruptor de horario coincide con el del precálculo
  const sameSession = () => !!predictions && !!predictions.session_factor === !!cfg.model.session_factor;

  const ctx = {
    cfg, playersJson, players: playersJson.players, byId, draw, results, odds: oddsJson, predictions, h2h: h2hJson,
    backtest, meta, bracket: br, profiles, predFresh, tournamentStats,
    pressure: store.get('oche-pressure', '0') === '1',
    _live: new Map(), _tourn: {}, _sub: new Map(), _value: new Map(),
    /** Jugador sin estadísticas reales: no se muestran predicciones suyas. */
    noData(id) { const p = byId[id]; return !p || !p.stats || p.data_quality === 'sin datos' || p.data_quality === 'ejemplo'; },
    hasData(m) { return !!(m && m.a && m.b && !this.noData(m.a) && !this.noData(m.b)); },
    prof(id) { return profiles[id] || (profiles[id] = unknownProfile(id, cfg, byId[id]?.category)); },
    variant() { return this.pressure ? 'with' : 'without'; },
    simulate(aId, bId, round, n, session = null) {
      const key = `${aId}|${bId}|${round}|${this.pressure}|${n || ''}|${session || ''}|${cfg.model.session_factor}`;
      if (!this._live.has(key)) {
        this._live.set(key, simulateMatch(this.prof(aId), this.prof(bId), cfg, round, { pressure: this.pressure, n: n || cfg.model.simulations, session }));
      }
      return this._live.get(key);
    },
    sessionOf,
    matchPred(mid, { liveIfMissing = true } = {}) {
      const m = br[mid];
      if (!m || !m.a || !m.b || !this.hasData(m)) return null;
      const pre = predictions?.matches?.[mid];
      if (pre && pre.a === m.a && pre.b === m.b && sameSession()) return pre[this.variant()];
      return liveIfMissing || !m.winner ? this.simulate(m.a, m.b, m.round, liveIfMissing ? undefined : 3000, sessionOf(m.scheduled_utc)) : null;
    },
    tournament() {
      let v = this.variant();
      if (predFresh && sameSession() && predictions?.tournament?.[v]) return predictions.tournament[v];
      v = `${v}|${cfg.model.session_factor}`;
      if (!this._tourn[v]) this._tourn[v] = simulateTournament(draw, results, profiles, cfg, { pressure: this.pressure, n: 6000 });
      return this._tourn[v];
    },
    subtree(mid) {
      if (this._sub.has(mid)) return this._sub.get(mid);
      const m = br[mid];
      const s = m.round === 'R1' ? new Set([m.a, m.b]) : new Set([...this.subtree(m.from[0]), ...this.subtree(m.from[1])]);
      this._sub.set(mid, s);
      return s;
    },
    oddsFor(mid) { return oddsJson.matches?.[mid] || {}; },
    valueCount(mid) {
      const key = `${mid}|${this.pressure}`;
      if (!this._value.has(key)) {
        const o = oddsJson.matches?.[mid];
        const m = br[mid];
        const pred = o && this.hasData(m) && this.matchPred(mid, { liveIfMissing: false });
        this._value.set(key, pred ? marketRows(pred, { a: m.a, b: m.b }, o, cfg).filter((r) => r.value).length : 0);
      }
      return this._value.get(key);
    },
  };
  return ctx;
}

function lastUpdate(ctx) {
  const stamps = [ctx.results.updated_utc, ctx.predictions?.generated_utc, ctx.playersJson.generated_utc, ctx.meta?.results_check_utc].filter(Boolean).sort();
  const last = stamps[stamps.length - 1];
  return last ? new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'full', timeStyle: 'short' }).format(new Date(last)) : null;
}

async function main() {
  const app = document.getElementById('app');
  let ctx;
  try {
    ctx = await load();
  } catch (e) {
    app.innerHTML = `<div class="notice red"><b>No se han podido cargar los datos.</b> ${esc(e.message)}. Si abres el archivo directamente desde el disco, el navegador bloquea la lectura de los JSON: sirve la carpeta con <code>python -m http.server</code> y entra en <code>http://localhost:8000</code>.</div>`;
    return;
  }
  ctx.lastUpdate = lastUpdate(ctx);
  document.getElementById('updated').textContent = `Última actualización: ${ctx.lastUpdate || 'sin datos'}`;

  const toggle = document.getElementById('pressure-toggle');
  toggle.checked = ctx.pressure;
  toggle.addEventListener('change', () => {
    ctx.pressure = toggle.checked;
    store.set('oche-pressure', ctx.pressure ? '1' : '0');
    route(false);
  });
  const stoggle = document.getElementById('session-toggle');
  if (stoggle) {
    stoggle.checked = !!ctx.cfg.model.session_factor;
    stoggle.addEventListener('change', () => {
      ctx.cfg.model.session_factor = stoggle.checked;
      store.set('oche-session', stoggle.checked ? '1' : '0');
      ctx._value.clear();
      route(false);
    });
  }
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    store.set('oche-theme', root.dataset.theme);
    route(false);
  });

  let current = null;
  async function route(scrollTop = true) {
    const hash = location.hash || '#/';
    const parts = hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
    const view = ROUTES[parts[0]] || home;
    setActiveTab(hash);
    if (current?.destroy) current.destroy();
    try {
      current = (await view(app, ctx, parts.slice(1))) || null;
    } catch (e) {
      console.error(e);
      app.innerHTML = `<div class="notice red">Esta página ha fallado al dibujarse: ${esc(e.message)}. <a href="#/">Volver al inicio</a>.</div>`;
    }
    if (scrollTop) window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', () => route(true));
  route(true);
}

main();
