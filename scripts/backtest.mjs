// Backtest del modelo con Mundiales anteriores, con y sin factor presión.
// Requiere data/snapshots/players_<año>.json (los genera scripts/backtest.py con datos
// anteriores a cada Mundial: sin mirar el futuro) y partidos tier=worlds en matches.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProfiles, matchWinProbExact, unknownProfile } from '../js/model.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const cfg = read('data/config.json');
const matches = read('data/matches.json').matches.filter((m) => m.tier === 'worlds' && m.winner && m.format?.type === 'sets');
const edition = (d) => (+d.slice(5, 7) >= 11 ? +d.slice(0, 4) + 1 : +d.slice(0, 4));

const years = {};
for (const m of matches) (years[edition(m.date)] ||= []).push(m);

const clip = (p) => Math.min(1 - 1e-6, Math.max(1e-6, p));
const empty = () => ({ n: 0, brier: 0, logloss: 0, hits: 0 });
const add = (acc, p, y) => { acc.n++; acc.brier += (p - y) ** 2; acc.logloss += -(y * Math.log(clip(p)) + (1 - y) * Math.log(1 - clip(p))); acc.hits += (p >= 0.5) === (y === 1) ? 1 : 0; };
const fin = (a) => (a.n ? { n: a.n, brier: +(a.brier / a.n).toFixed(4), logloss: +(a.logloss / a.n).toFixed(4), accuracy: +(a.hits / a.n).toFixed(4) } : null);

const perYear = [];
const tot = { with: empty(), without: empty() };
for (const [y, ms] of Object.entries(years).sort()) {
  const snapFile = path.join(ROOT, 'data', 'snapshots', `players_${y}.json`);
  if (!fs.existsSync(snapFile)) continue;
  const profiles = buildProfiles(JSON.parse(fs.readFileSync(snapFile, 'utf8')), cfg);
  const acc = { with: empty(), without: empty() };
  for (const m of ms) {
    const A = profiles[m.p1] || unknownProfile(m.p1, cfg), B = profiles[m.p2] || unknownProfile(m.p2, cfg);
    const c = { ...cfg, rounds: [{ id: m.round, best_of_sets: m.format.best_of }] };
    const yv = m.winner === m.p1 ? 1 : 0;
    for (const k of ['with', 'without']) {
      const p = matchWinProbExact(A, B, c, m.round, k === 'with');
      add(acc[k], p, yv); add(tot[k], p, yv);
    }
  }
  perYear.push({ year: +y, with: fin(acc.with), without: fin(acc.without) });
}
const out = {
  generated_utc: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
  status: tot.with.n >= 30 ? 'ok' : tot.with.n > 0 ? 'muestra insuficiente' : 'sin datos',
  note: tot.with.n >= 30 ? 'Menor Brier y log-loss = mejor. Acierto = % de partidos en que el favorito del modelo ganó.'
    : 'Aún no hay suficiente histórico de Mundiales anteriores (mínimo 30 partidos). Ejecuta scripts/fetch_history.py y después scripts/backtest.py.',
  overall: { with: fin(tot.with), without: fin(tot.without) },
  years: perYear,
};
fs.writeFileSync(path.join(ROOT, 'data', 'backtest.json'), JSON.stringify(out, null, 2) + '\n');
console.error('[dardos] backtest.json:', out.status, JSON.stringify(out.overall));
