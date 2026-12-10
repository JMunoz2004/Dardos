// Calibración: busca los parámetros del modelo que mejor predicen los Mundiales
// anteriores (log-loss), usando snapshots de jugadores construidos SOLO con datos
// previos a cada Mundial. Imprime una tabla; con --write guarda el mejor en config.json.
//   node scripts/calibrate.mjs [--from 2016] [--write] [--tag hl180]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProfiles, matchWinProbExact, unknownProfile } from '../js/model.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const FROM = +arg('--from', 2016);
const TAG = arg('--tag', '');
const cfg0 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/config.json'), 'utf8'));
if (process.env.PVOL) cfg0.model.player_volatility = process.env.PVOL === '1';
const matches = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/matches.json'), 'utf8')).matches
  .filter((m) => m.tier === 'worlds' && m.winner && m.format?.type === 'sets' && m.format.best_of <= 13);
const edition = (d) => (+d.slice(5, 7) >= 11 ? +d.slice(0, 4) + 1 : +d.slice(0, 4));
const byYear = {};
for (const m of matches) { const y = edition(m.date); if (y >= FROM) (byYear[y] ||= []).push(m); }
const snaps = {};
for (const y of Object.keys(byYear)) {
  const f = path.join(ROOT, 'data/snapshots', `players_${y}.json`);
  if (fs.existsSync(f)) snaps[y] = JSON.parse(fs.readFileSync(f, 'utf8'));
}
const years = Object.keys(snaps);
console.error(`[calibrar${TAG ? ' ' + TAG : ''}] años ${years.join(', ')}; partidos ${years.reduce((a, y) => a + byYear[y].length, 0)}`);

function evaluate(over) {
  const cfg = { ...cfg0, model: { ...cfg0.model, ...over } };
  let n = 0, ll = 0, br = 0, hit = 0;
  for (const y of years) {
    const P = buildProfiles(snaps[y], cfg);
    for (const m of byYear[y]) {
      const A = P[m.p1] || unknownProfile(m.p1, cfg), B = P[m.p2] || unknownProfile(m.p2, cfg);
      const c = { ...cfg, rounds: [{ id: m.round, best_of_sets: m.format.best_of }] };
      const p = Math.min(1 - 1e-6, Math.max(1e-6, matchWinProbExact(A, B, c, m.round, over.pressure_logit_scale > 0)));
      const yv = m.winner === m.p1 ? 1 : 0;
      n++; ll += -(yv * Math.log(p) + (1 - yv) * Math.log(1 - p)); br += (p - yv) ** 2; hit += (p >= 0.5) === (yv === 1) ? 1 : 0;
    }
  }
  return { n, logloss: ll / n, brier: br / n, acc: hit / n };
}

const grid = [];
for (const beta_avg of (process.env.BETAS || '0.09,0.11,0.13,0.16,0.2,0.25').split(',').map(Number))
  for (const day_sd of (process.env.SDS || '2.5,3,4,5,6,7').split(',').map(Number))
    for (const checkout_weight of [0])
      for (const form_weight of (process.env.FORMS || '0,0.3').split(',').map(Number))
        for (const pressure_logit_scale of (process.env.PRESS || '0,1,2').split(',').map(Number))
          grid.push({ beta_avg, day_sd, checkout_weight, form_weight, pressure_logit_scale });

const base = evaluate({});
const res = grid.map((g) => ({ ...g, ...evaluate(g) })).sort((a, b) => a.logloss - b.logloss);
const best = res[0];
const bestNoP = res.find((r) => r.pressure_logit_scale === 0);
const bestP = res.find((r) => r.pressure_logit_scale > 0);
const f = (r) => `ll=${r.logloss.toFixed(4)} brier=${r.brier.toFixed(4)} acierto=${(100 * r.acc).toFixed(1)}%`;
console.log(`RESUMEN${TAG ? ' ' + TAG : ''} n=${base.n}`);
console.log(`  actual      ${f(base)}`);
console.log(`  mejor       ${f(best)} ${JSON.stringify({ beta_avg: best.beta_avg, day_sd: best.day_sd, checkout_weight: best.checkout_weight, form_weight: best.form_weight, pressure_logit_scale: best.pressure_logit_scale })}`);
console.log(`  mejor sin presión ${f(bestNoP)} beta=${bestNoP.beta_avg} sd=${bestNoP.day_sd} co=${bestNoP.checkout_weight} forma=${bestNoP.form_weight}`);
console.log(`  mejor con presión ${f(bestP)} beta=${bestP.beta_avg} sd=${bestP.day_sd} co=${bestP.checkout_weight} forma=${bestP.form_weight} escala=${bestP.pressure_logit_scale}`);
console.log('  top 8:');
for (const r of res.slice(0, 8)) console.log(`   ${f(r)} beta=${r.beta_avg} sd=${r.day_sd} co=${r.checkout_weight} forma=${r.form_weight} presión=${r.pressure_logit_scale}`);
if (process.argv.includes('--write')) {
  const out = { ...cfg0, model: { ...cfg0.model, beta_avg: best.beta_avg, day_sd: best.day_sd, checkout_weight: best.checkout_weight, form_weight: best.form_weight, pressure_logit_scale: best.pressure_logit_scale || cfg0.model.pressure_logit_scale } };
  fs.writeFileSync(path.join(ROOT, 'data/config.json'), JSON.stringify(out, null, 2) + '\n');
}
