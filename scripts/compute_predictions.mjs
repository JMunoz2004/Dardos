// Precalcula data/predictions.json con el MISMO modelo que usa la web (js/model.js).
//   node scripts/compute_predictions.mjs            (todo)
//   node scripts/compute_predictions.mjs --fast     (menos simulaciones, para pruebas)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProfiles, resolveBracket, simulateMatch, simulateTournament, unknownProfile, sessionOf, matchWinProbExact } from '../js/model.js';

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

// ---------------------------------------------------------------------------
// Cómo va el modelo en este Mundial: cada partido jugado se evalúa con la foto de
// los jugadores ANTERIOR al torneo (data/players_pre.json), sin mirar resultados.
// ---------------------------------------------------------------------------
{
  const preFile = path.join(ROOT, 'data', 'players_pre.json');
  if (fs.existsSync(preFile)) {
    const pre = JSON.parse(fs.readFileSync(preFile, 'utf8'));
    const preById = Object.fromEntries(pre.players.map((p) => [p.id, p]));
    const preProf = buildProfiles(pre, cfg);
    const nd = (id) => !preById[id] || !preById[id].stats || ['sin datos', 'ejemplo'].includes(preById[id].data_quality);
    const cfgPre = { ...cfg, model: { ...cfg.model, session_factor: false } };
    const rows = [];
    for (const m of Object.values(bracket)) {
      if (!m.winner || !m.a || !m.b) continue;
      const r = m.result;
      const noData = nd(m.a) || nd(m.b);
      const pA = noData ? null : matchWinProbExact(preProf[m.a] || unknownProfile(m.a, cfg), preProf[m.b] || unknownProfile(m.b, cfg), cfgPre, m.round, false);
      const pick = noData && nd(m.a) !== nd(m.b) ? (nd(m.a) ? m.b : m.a) : null;
      rows.push({ id: m.id, round: m.round, a: m.a, b: m.b, winner: m.winner, score: r.score,
        start_utc: r.start_utc || m.scheduled_utc || null, session: sessionOf(r.start_utc || m.scheduled_utc),
        p_a_pre: pA == null ? null : +pA.toFixed(4), pick, stats: r.stats || {} });
    }
    const scored = rows.filter((x) => x.p_a_pre != null);
    let brier = 0, ll = 0, hits = 0;
    for (const x of scored) {
      const y = x.winner === x.a ? 1 : 0, p = Math.min(1 - 1e-6, Math.max(1e-6, x.p_a_pre));
      brier += (p - y) ** 2; ll += -(y * Math.log(p) + (1 - y) * Math.log(1 - p)); hits += (p >= 0.5) === (y === 1) ? 1 : 0;
    }
    const picks = rows.filter((x) => x.pick);
    const bins = [0.5, 0.6, 0.7, 0.8, 0.9].map((lo) => {
      const inBin = scored.filter((x) => { const pf = Math.max(x.p_a_pre, 1 - x.p_a_pre); return pf >= lo && (pf < lo + 0.1 || (lo === 0.9 && pf <= 1)); });
      const won = inBin.filter((x) => (x.p_a_pre >= 0.5 ? x.a : x.b) === x.winner).length;
      const exp = inBin.reduce((a, x) => a + Math.max(x.p_a_pre, 1 - x.p_a_pre), 0);
      return { from: lo, to: +(lo + 0.1).toFixed(1), n: inBin.length, won, expected: inBin.length ? +(exp / inBin.length).toFixed(3) : null };
    });
    const ts = {
      generated_utc: out.generated_utc,
      note: 'Probabilidades calculadas con los datos anteriores al 11/12/2026, sin factor presión ni horario.',
      summary: { played: rows.length, scored: scored.length, hits, accuracy: scored.length ? +(hits / scored.length).toFixed(4) : null,
        brier: scored.length ? +(brier / scored.length).toFixed(4) : null, logloss: scored.length ? +(ll / scored.length).toFixed(4) : null,
        picks: picks.length, picks_hit: picks.filter((x) => x.pick === x.winner).length, calibration: bins },
      matches: rows,
    };
    const tsFile = path.join(ROOT, 'data', 'tournament_stats.json');
    const same = fs.existsSync(tsFile) && JSON.stringify({ ...JSON.parse(fs.readFileSync(tsFile, 'utf8')), generated_utc: null }) === JSON.stringify({ ...ts, generated_utc: null });
    if (!same) fs.writeFileSync(tsFile, JSON.stringify(ts));
    console.error(`[dardos] tournament_stats.json: ${rows.length} jugados, acierto ${ts.summary.accuracy}, Brier ${ts.summary.brier}`);
  }
}
