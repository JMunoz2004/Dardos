// Precalcula data/predictions.json con el MISMO modelo que usa la web (js/model.js).
//   node scripts/compute_predictions.mjs            (todo)
//   node scripts/compute_predictions.mjs --fast     (menos simulaciones, para pruebas)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProfiles, resolveBracket, simulateMatch, simulateTournament, unknownProfile, sessionOf } from '../js/model.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f, d) => (fs.existsSync(path.join(ROOT, 'data', f)) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8')) : d);
const fast = process.argv.includes('--fast');

const cfg = read('config.json');
const players = read('players.json');
const draw = read('draw.json');
const results = read('results.json', { results: {} });
// horario de rondas posteriores (Flashscore) → hora del partido
const schedule = read('schedule.json', { matches: {} }).matches || {};
for (const m of draw.matches) if (!m.scheduled_utc && schedule[m.id]) m.scheduled_utc = schedule[m.id];
if (fast) { cfg.model.simulations = 2000; cfg.model.tournament_simulations = 4000; }

const profiles = buildProfiles(players, cfg);
const byId = Object.fromEntries(players.players.map((p) => [p.id, p]));
const noData = (id) => !byId[id] || !byId[id].stats || ['sin datos', 'ejemplo'].includes(byId[id].data_quality);
const prof = (id) => profiles[id] || (profiles[id] = unknownProfile(id, cfg));
const seedOf = (id) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, cfg.model.seed);

// Redondeo para que el JSON no pese de más
const round = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? +v.toFixed(4) : v)));

const bracket = resolveBracket(draw, results);
const matches = {};
let n = 0;
for (const m of Object.values(bracket)) {
  if (!m.a || !m.b || m.winner) continue;
  if (noData(m.a) || noData(m.b)) continue; // sin datos → sin predicción
  const A = prof(m.a), B = prof(m.b), seed = seedOf(m.id);
  matches[m.id] = {
    a: m.a, b: m.b, round: m.round,
    session: sessionOf(m.scheduled_utc),
    with: round(simulateMatch(A, B, cfg, m.round, { pressure: true, seed, session: sessionOf(m.scheduled_utc) })),
    without: round(simulateMatch(A, B, cfg, m.round, { pressure: false, seed, session: sessionOf(m.scheduled_utc) })),
  };
  n++;
}
const tournament = {
  with: simulateTournament(draw, results, profiles, cfg, { pressure: true }),
  without: simulateTournament(draw, results, profiles, cfg, { pressure: false }),
};

const resultsKey = Object.entries(results.results || {}).map(([k, r]) => `${k}:${(r.score || []).join('-')}`).sort().join(',');
const out = { generated_utc: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), results_key: resultsKey, session_factor: !!cfg.model.session_factor, simulations: cfg.model.simulations,
  tournament_simulations: cfg.model.tournament_simulations, matches, tournament };
const file = path.join(ROOT, 'data', 'predictions.json');
const body = (o) => JSON.stringify({ ...o, generated_utc: null });
if (fs.existsSync(file) && body(JSON.parse(fs.readFileSync(file, 'utf8'))) === body(out)) {
  console.error('[dardos] predictions.json sin cambios');
} else {
  fs.writeFileSync(file + '.tmp', JSON.stringify(out));
  JSON.parse(fs.readFileSync(file + '.tmp', 'utf8'));
  fs.renameSync(file + '.tmp', file);
  console.error(`[dardos] predictions.json actualizado (${n} partidos, torneo ${cfg.model.tournament_simulations} sims)`);
}
