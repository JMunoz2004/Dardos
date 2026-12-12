// =============================================================================
// MODELO DE PREDICCIÓN — Mundial PDC
// Módulo ES sin dependencias: lo usa la web y también Node (scripts/*.mjs) para
// precalcular data/predictions.json. Una sola implementación = mismos números.
//
// 1) Perfil de cada jugador: "rating" = media efectiva (ponderada por recencia +
//    forma) + peso × (checkout% − 40). Sin datos → prior según cabeza de serie.
// 2) Prob. de ganar un leg sacando: logit(base_hold(nivel)) + β·Δrating (+ presión).
// 3) Probabilidad exacta de partido por programación dinámica (legs → sets → partido).
// 4) Monte Carlo leg a leg (10.000 sims) para los mercados.
// 5) Torneo: Monte Carlo del cuadro usando las probabilidades exactas de partido;
//    los partidos ya jugados usan el resultado real.
// =============================================================================
import { makeRng } from './rng.js';

const logit = (p) => Math.log(p / (1 - p));
const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);

// Φ normal estándar (Abramowitz-Stegun)
export function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

// -----------------------------------------------------------------------------
// Perfiles
// -----------------------------------------------------------------------------
export function priorAvg(p, cfg) {
  const pr = cfg.model.priors;
  if (p.seed) {
    const f = (p.seed - 1) / 31;
    return pr.seed_top_avg - f * (pr.seed_top_avg - pr.seed_bottom_avg);
  }
  if (p.category === 'ranked') return pr.ranked_avg;
  return pr.qualifier_avg;
}

export function buildProfile(p, cfg, popVol = null) {
  const m = cfg.model;
  const s = p.stats || null;
  const a = (s && s.avg) || {};
  const prior = priorAvg(p, cfg);
  const baseAvg = num(a.weighted) ?? num(a.m6) ?? num(a.m12) ?? num(a.all);
  const hasData = baseAvg !== null;
  const trend = num(p.form && p.form.trend_avg_3m) ?? 0;
  const avg = hasData ? baseAvg + m.form_weight * clamp(trend, -4, 4) : prior;
  const co = num(s && s.checkout_pct) ?? m.priors.checkout_pct;
  const legsWon = num(s && s.legs_won);
  const legs = num(s && s.legs_played);
  const perWon = (k, fallback) => {
    const v = num(s && s[k]);
    if (v === null || !legsWon) return fallback;
    const K = 400; // shrinkage hacia el valor esperado por nivel
    return (v + fallback * K) / (legsWon + K);
  };
  const co100Prior = clamp(0.07 + 0.0025 * (avg - 90), 0.03, 0.12);
  const nine0 = m.priors.nine_per_leg * Math.exp(0.15 * (avg - 97));
  const nineK = 4000;
  const nine = ((num(s && s.nine_darters) ?? 0) + nine0 * nineK) / ((legs ?? 0) + nineK);
  const pl = (s && s.per_leg) || {};
  // volatilidad relativa del jugador (EWMA de sus medias / media de la población)
  const vol = num(s && s.avg_vol);
  const volRel = vol && popVol ? clamp(vol / popVol, 0.6, 1.6) : 1;
  const ses = (s && s.session) || {};
  return {
    id: p.id, name: p.name, seed: p.seed ?? null, hasData, volRel,
    session: { tarde: num(ses.tarde && ses.tarde.effect) ?? 0, noche: num(ses.noche && ses.noche.effect) ?? 0 },
    avg,
    co,
    rating: avg + m.checkout_weight * (co - m.checkout_ref),
    pi: num(p.pressure && p.pressure.index) ?? 0,
    s180: num(pl.s180) ?? Math.max(0.04, 0.018 * (avg - 78)),
    co100: perWon('co_100plus', co100Prior),
    co170: perWon('co_170', 0.0022),
    bull: perWon('bull_finishes', 0.014),
    nine,
  };
}

export function buildProfiles(playersJson, cfg) {
  const map = {};
  for (const p of playersJson.players) map[p.id] = buildProfile(p, cfg, playersJson.avg_vol_pop ?? null);
  return map;
}

// Perfil genérico para un jugador desconocido (p. ej. id en draw sin ficha)
export function unknownProfile(id, cfg, category = 'qualifier') {
  return buildProfile({ id, name: id, category }, cfg);
}

// -----------------------------------------------------------------------------
// Probabilidad de leg
// -----------------------------------------------------------------------------
export function roundFormat(cfg, roundId) {
  const r = cfg.rounds.find((x) => x.id === roundId) || cfg.rounds[0];
  return { bestOfSets: r.best_of_sets, setsToWin: (r.best_of_sets + 1) / 2, legsToWin: (cfg.set.best_of_legs + 1) / 2 };
}

/** Prob. de que A gane un leg en el que A saca. ctx.pw = peso de presión aplicado (0 = sin presión). */
export function holdProb(A, B, cfg, pw = 0, delta = 0) {
  const m = cfg.model;
  const meanAvg = (A.avg + B.avg) / 2;
  const base = clamp(m.base_hold_at_85 + m.base_hold_slope * (meanAvg - 85), 0.5, 0.8);
  let z = logit(base) + m.beta_avg * (A.rating - B.rating + delta);
  if (pw) z += m.pressure_logit_scale * (A.pi - B.pi) * pw;
  return clamp(sigmoid(z), 0.02, 0.98);
}

/** Tabla de probabilidades de leg para A: [A saca | B saca] × [normal | momento decisivo].
 *  delta = diferencia de "forma del día" (puntos de rating a favor de A). */
export function legTable(A, B, cfg, roundId, pressure, delta = 0) {
  const m = cfg.model;
  const w = pressure ? (m.pressure_weight_by_round[roundId] ?? 0.5) : 0;
  const wd = w * m.pressure_decider_multiplier;
  return {
    aServe: [holdProb(A, B, cfg, w, delta), holdProb(A, B, cfg, wd, delta)],
    bServe: [1 - holdProb(B, A, cfg, w, -delta), 1 - holdProb(B, A, cfg, wd, -delta)],
  };
}

// Cuadratura de Gauss-Hermite (7 puntos) para integrar la forma del día ~ N(0, σ)
const GH_X = [-2.6519613568352334, -1.6735516287674714, -0.8162878828589647, 0, 0.8162878828589647, 1.6735516287674714, 2.6519613568352334];
const GH_W = [0.0009717812450995192, 0.05451558281912703, 0.4256072526101278, 0.8102646175568073, 0.4256072526101278, 0.05451558281912703, 0.0009717812450995192];
/** Ventaja de rating de A sobre B por la sesión (tarde/noche), si el factor horario está activo. */
export function sessionDelta(A, B, cfg, session) {
  if (!session || !cfg.model.session_factor) return 0;
  return (A.session?.[session] ?? 0) - (B.session?.[session] ?? 0);
}

const dayDiffSd = (cfg, A, B) => {
  const base = cfg.model.day_sd ?? 0;
  if (!cfg.model.player_volatility || !A || !B) return base * Math.SQRT2;
  return base * Math.sqrt((A.volRel ?? 1) ** 2 + (B.volRel ?? 1) ** 2);
};

// -----------------------------------------------------------------------------
// Reglas de un set (compartidas por la DP y el Monte Carlo)
// -----------------------------------------------------------------------------
function setRules(cfg, deciding) {
  const L = (cfg.set.best_of_legs + 1) / 2;
  const twoClear = deciding && cfg.deciding_set.two_clear_legs;
  const sd = cfg.deciding_set.sudden_death_at ?? 5;
  const wins = (i, j) => (twoClear ? (i >= L && i - j >= 2) || (i === sd + 1 && j === sd) : i === L);
  const isDeciderLeg = (i, j) => wins(i + 1, j) && wins(j + 1, i);
  return { wins, isDeciderLeg };
}

// -----------------------------------------------------------------------------
// Probabilidad EXACTA de partido (programación dinámica)
// -----------------------------------------------------------------------------
function setWinProb(T, cfg, aStarts, deciding) {
  const { wins, isDeciderLeg } = setRules(cfg, deciding);
  const memo = new Map();
  const f = (i, j) => {
    if (wins(i, j)) return 1;
    if (wins(j, i)) return 0;
    const key = i * 16 + j;
    if (memo.has(key)) return memo.get(key);
    const aServes = ((i + j) % 2 === 0) === aStarts;
    const hot = deciding || isDeciderLeg(i, j) ? 1 : 0;
    const p = aServes ? T.aServe[hot] : T.bServe[hot];
    const v = p * f(i + 1, j) + (1 - p) * f(i, j + 1);
    memo.set(key, v);
    return v;
  };
  return f(0, 0);
}

export function matchWinProbExact(A, B, cfg, roundId, pressure = true, session = null) {
  const sd = dayDiffSd(cfg, A, B);
  const sDelta = sessionDelta(A, B, cfg, session);
  if (!sd) return matchWinProbGiven(A, B, cfg, roundId, pressure, sDelta);
  let acc = 0;
  for (let k = 0; k < GH_X.length; k++) {
    acc += (GH_W[k] / Math.sqrt(Math.PI)) * matchWinProbGiven(A, B, cfg, roundId, pressure, sDelta + Math.SQRT2 * GH_X[k] * sd);
  }
  return acc;
}

function matchWinProbGiven(A, B, cfg, roundId, pressure, delta) {
  const T = legTable(A, B, cfg, roundId, pressure, delta);
  const { setsToWin: S } = roundFormat(cfg, roundId);
  const ps = {
    normal: [setWinProb(T, cfg, true, false), setWinProb(T, cfg, false, false)],
    deciding: [setWinProb(T, cfg, true, true), setWinProb(T, cfg, false, true)],
  };
  const solve = (aStartsMatch) => {
    const memo = new Map();
    const g = (sa, sb) => {
      if (sa === S) return 1;
      if (sb === S) return 0;
      const key = sa * 16 + sb;
      if (memo.has(key)) return memo.get(key);
      const aStartsSet = ((sa + sb) % 2 === 0) === aStartsMatch;
      const deciding = sa === S - 1 && sb === S - 1;
      const p = (deciding ? ps.deciding : ps.normal)[aStartsSet ? 0 : 1];
      const v = p * g(sa + 1, sb) + (1 - p) * g(sa, sb + 1);
      memo.set(key, v);
      return v;
    };
    return g(0, 0);
  };
  return 0.5 * solve(true) + 0.5 * solve(false); // bull-up 50/50 para el saque inicial
}

// -----------------------------------------------------------------------------
// Monte Carlo de un partido + mercados
// -----------------------------------------------------------------------------
export function simulateMatch(A, B, cfg, roundId, opts = {}) {
  const n = opts.n ?? cfg.model.simulations;
  const rng = makeRng(opts.seed ?? cfg.model.seed);
  const pressure = opts.pressure ?? true;
  const session = opts.session ?? null;
  const sDelta = sessionDelta(A, B, cfg, session);
  const sesA = session && cfg.model.session_factor ? (A.session?.[session] ?? 0) : 0;
  const sesB = session && cfg.model.session_factor ? (B.session?.[session] ?? 0) : 0;
  const T0 = legTable(A, B, cfg, roundId, pressure, sDelta);
  const daySd = dayDiffSd(cfg, A, B);
  const { setsToWin: S } = roundFormat(cfg, roundId);
  const rules = [setRules(cfg, false), setRules(cfg, true)];
  const r180 = cfg.model.s180_dispersion;
  const sdK = cfg.model.avg_sd_k;

  const score = new Map();
  const legsHist = new Map();
  const s180Tot = new Map(), s180A = new Map(), s180B = new Map();
  const inc = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  let aWins = 0, firstSetA = 0, firstLegA = 0, mostA = 0, mostB = 0, mostTie = 0;
  let co100A = 0, co100B = 0, co100Any = 0, co170A = 0, co170B = 0, co170Any = 0;
  let bullA = 0, bullB = 0, bullAny = 0, nineAny = 0, sumLegs = 0, sumS180A = 0, sumS180B = 0;
  const hiBuckets = { '<100': 0, '100-129': 0, '130-149': 0, '150-169': 0, '170': 0 };
  const hiBucketsA = { ...hiBuckets }, hiBucketsB = { ...hiBuckets };
  const avgA = A.avg + sesA, avgB = B.avg + sesB;
  const avgLinesA = linesAround(avgA), avgLinesB = linesAround(avgB);
  const avgOverA = avgLinesA.map(() => 0), avgOverB = avgLinesB.map(() => 0);

  const coDraw = (P) => { // valor de checkout de un leg ganado → [bucket, ¿100+?, ¿170?, ¿bull?]
    const u = rng.next();
    const isBull = rng.next() < P.bull;
    if (u < P.co170) return [4, true, true, true];
    if (u < P.co100) {
      const v = rng.next();
      return [v < 0.13 ? 3 : v < 0.35 ? 2 : 1, true, false, isBull];
    }
    return [0, false, false, isBull];
  };
  const bucketNames = ['<100', '100-129', '130-149', '150-169', '170'];

  for (let it = 0; it < n; it++) {
    const aStartsMatch = rng.next() < 0.5;
    const dayDelta = daySd ? rng.normal() * daySd : 0;   // forma del día (A − B)
    const T = daySd ? legTable(A, B, cfg, roundId, pressure, sDelta + dayDelta) : T0;
    const dayA = dayDelta / 2, dayB = -dayDelta / 2;     // reparto aproximado para la media del partido
    let sa = 0, sb = 0, legsA = 0, legsB = 0, legNo = 0;
    let hiA = 0, hiB = 0, c100a = false, c100b = false, c170a = false, c170b = false, ba = false, bb = false;
    while (sa < S && sb < S) {
      const deciding = sa === S - 1 && sb === S - 1;
      const R = rules[deciding ? 1 : 0];
      const aStartsSet = ((sa + sb) % 2 === 0) === aStartsMatch;
      let i = 0, j = 0;
      while (!R.wins(i, j) && !R.wins(j, i)) {
        const aServes = ((i + j) % 2 === 0) === aStartsSet;
        const hot = deciding || R.isDeciderLeg(i, j) ? 1 : 0;
        const p = aServes ? T.aServe[hot] : T.bServe[hot];
        const aWon = rng.next() < p;
        if (legNo === 0 && aWon) firstLegA++;
        legNo++;
        if (aWon) {
          i++; legsA++;
          const [bk, c1, c7, bu] = coDraw(A);
          if (bk > hiA) hiA = bk; c100a ||= c1; c170a ||= c7; ba ||= bu;
        } else {
          j++; legsB++;
          const [bk, c1, c7, bu] = coDraw(B);
          if (bk > hiB) hiB = bk; c100b ||= c1; c170b ||= c7; bb ||= bu;
        }
      }
      if (R.wins(i, j)) sa++; else sb++;
      if (sa + sb === 1 && sa === 1) firstSetA++;
    }
    if (sa > sb) aWins++;
    inc(score, `${sa}-${sb}`);
    const L = legsA + legsB;
    sumLegs += L;
    inc(legsHist, L);
    const xa = rng.negbin(L * A.s180, r180), xb = rng.negbin(L * B.s180, r180);
    sumS180A += xa; sumS180B += xb;
    inc(s180A, xa); inc(s180B, xb); inc(s180Tot, xa + xb);
    if (xa > xb) mostA++; else if (xb > xa) mostB++; else mostTie++;
    if (c100a) co100A++; if (c100b) co100B++; if (c100a || c100b) co100Any++;
    if (c170a) co170A++; if (c170b) co170B++; if (c170a || c170b) co170Any++;
    if (ba) bullA++; if (bb) bullB++; if (ba || bb) bullAny++;
    hiBuckets[bucketNames[Math.max(hiA, hiB)]]++;
    hiBucketsA[bucketNames[hiA]]++; hiBucketsB[bucketNames[hiB]]++;
    nineAny += 1 - Math.pow(1 - A.nine, L) * Math.pow(1 - B.nine, L);
    const sd = sdK / Math.sqrt(Math.max(L, 3));
    avgLinesA.forEach((ln, k) => { avgOverA[k] += 1 - normCdf((ln - avgA - dayA) / sd); });
    avgLinesB.forEach((ln, k) => { avgOverB[k] += 1 - normCdf((ln - avgB - dayB) / sd); });
  }

  const P = (x) => x / n;
  const scoreProbs = {};
  for (let x = 0; x < S; x++) scoreProbs[`${S}-${x}`] = P(score.get(`${S}-${x}`) || 0);
  for (let x = 0; x < S; x++) scoreProbs[`${x}-${S}`] = P(score.get(`${x}-${S}`) || 0);

  // Totales de sets
  const totalSets = [];
  for (let t = S; t < 2 * S - 1; t++) {
    let over = 0;
    for (const [k, c] of score) { const [x, y] = k.split('-').map(Number); if (x + y > t + 0.5) over += c; }
    totalSets.push({ line: t + 0.5, over: P(over), under: 1 - P(over) });
  }
  // Hándicap de sets
  const handicap = [];
  for (let h = 1; h < S; h++) {
    let aBy = 0, bBy = 0;
    for (const [k, c] of score) { const [x, y] = k.split('-').map(Number); if (x - y > h) aBy += c; if (y - x > h) bBy += c; }
    handicap.push({ line: h + 0.5, a: P(aBy), b: P(bBy) });
  }

  const meanLegs = sumLegs / n;
  const dist = (h) => Object.fromEntries([...h.entries()].sort((x, y) => x[0] - y[0]).map(([k, v]) => [k, +(v / n).toFixed(5)]));
  const avgSd = Math.sqrt(sdK * sdK / Math.max(meanLegs, 3) + (daySd / 2) ** 2);
  return {
    round: roundId, n, pressure,
    a: A.id, b: B.id,
    winner: { a: P(aWins), b: 1 - P(aWins) },
    exact: matchWinProbExact(A, B, cfg, roundId, pressure),
    leg: { aServe: T0.aServe[0], bServe: T0.bServe[0] },
    correct_score: scoreProbs,
    total_sets: totalSets,
    handicap_sets: handicap,
    total_legs: { mean: meanLegs, lines: overUnder(legsHist, n, linesAround(meanLegs, 3, 2)) },
    first_set: { a: P(firstSetA), b: 1 - P(firstSetA) },
    first_leg: { a: P(firstLegA), b: 1 - P(firstLegA) },
    s180: {
      total: { mean: (sumS180A + sumS180B) / n, lines: overUnder(s180Tot, n, linesAround((sumS180A + sumS180B) / n, 3, 1)) },
      a: { mean: sumS180A / n, lines: overUnder(s180A, n, linesAround(sumS180A / n, 2, 1)) },
      b: { mean: sumS180B / n, lines: overUnder(s180B, n, linesAround(sumS180B / n, 2, 1)) },
      most: { a: P(mostA), b: P(mostB), tie: P(mostTie) },
    },
    co_100plus: { any: P(co100Any), a: P(co100A), b: P(co100B) },
    co_170: { any: P(co170Any), a: P(co170A), b: P(co170B) },
    bull_finish: { any: P(bullAny), a: P(bullA), b: P(bullB) },
    highest_co: Object.fromEntries(Object.entries(hiBuckets).map(([k, v]) => [k, P(v)])),
    highest_co_a: Object.fromEntries(Object.entries(hiBucketsA).map(([k, v]) => [k, P(v)])),
    highest_co_b: Object.fromEntries(Object.entries(hiBucketsB).map(([k, v]) => [k, P(v)])),
    session,
    nine_darter: nineAny / n,
    dist: { legs: dist(legsHist), s180_total: dist(s180Tot), s180_a: dist(s180A), s180_b: dist(s180B) },
    average: {
      sd: avgSd,
      a: { mean: avgA, lines: avgLinesA.map((l, k) => ({ line: l, over: avgOverA[k] / n, under: 1 - avgOverA[k] / n })) },
      b: { mean: avgB, lines: avgLinesB.map((l, k) => ({ line: l, over: avgOverB[k] / n, under: 1 - avgOverB[k] / n })) },
    },
  };
}

function linesAround(mu, half = 2, step = 1) {
  const c = Math.round(mu - 0.5) + 0.5;
  const out = [];
  for (let k = -half; k <= half; k++) { const l = c + k * step; if (l > 0) out.push(l); }
  return out;
}

function overUnder(hist, n, lines) {
  return lines.map((line) => {
    let over = 0;
    for (const [k, c] of hist) if (k > line) over += c;
    return { line, over: over / n, under: 1 - over / n };
  }).filter((x) => x.over > 0.02 && x.over < 0.98);
}

// -----------------------------------------------------------------------------
// Cuadro y simulación del torneo
// -----------------------------------------------------------------------------
export const ROUND_ORDER = ['R1', 'R2', 'R3', 'R4', 'QF', 'SF', 'F'];

/** Ganador real de un partido de results.json (acepta id, "a"/"b" o el marcador). */
export function realWinner(res, a, b) {
  if (!res || !a || !b) return null;
  if (res.winner === a || res.winner === b) return res.winner;
  if (res.winner === 'a') return a;
  if (res.winner === 'b') return b;
  const [x, y] = res.score || [];
  return x > y ? a : y > x ? b : null;
}

/** Resuelve qué jugadores están en cada partido con los resultados reales. */
export function resolveBracket(draw, results) {
  const res = (results && results.results) || {};
  const out = {};
  for (const m of [...draw.matches].sort((x, y) => ROUND_ORDER.indexOf(x.round) - ROUND_ORDER.indexOf(y.round))) {
    const a = m.round === 'R1' ? m.a : out[m.from[0]]?.winner ?? null;
    const b = m.round === 'R1' ? m.b : out[m.from[1]]?.winner ?? null;
    out[m.id] = { ...m, a, b, result: res[m.id] || null, winner: realWinner(res[m.id], a, b) };
  }
  return out;
}

export function simulateTournament(draw, results, profiles, cfg, opts = {}) {
  const n = opts.n ?? cfg.model.tournament_simulations;
  const pressure = opts.pressure ?? true;
  const rng = makeRng((opts.seed ?? cfg.model.seed) + (pressure ? 1 : 2));
  const bracket = resolveBracket(draw, results);
  const order = Object.values(bracket).sort((x, y) => ROUND_ORDER.indexOf(x.round) - ROUND_ORDER.indexOf(y.round) || x.id.localeCompare(y.id));
  const cache = new Map();
  const prof = (id) => profiles[id] || (profiles[id] = unknownProfile(id, cfg));
  const pWin = (a, b, round, session) => {
    const key = `${a}|${b}|${round}|${session || ''}`;
    let v = cache.get(key);
    if (v === undefined) { v = matchWinProbExact(prof(a), prof(b), cfg, round, pressure, session); cache.set(key, v); }
    return v;
  };

  const reach = {}; // reach[pid][round] = nº de sims en que juega esa ronda; W = campeón
  const occ = {};   // occ[matchId][pid]
  const bump = (o, k1, k2) => { (o[k1] ||= {}); o[k1][k2] = (o[k1][k2] || 0) + 1; };
  const winnerOf = {};
  for (let it = 0; it < n; it++) {
    for (const m of order) {
      const a = m.round === 'R1' ? m.a : winnerOf[m.from[0]];
      const b = m.round === 'R1' ? m.b : winnerOf[m.from[1]];
      bump(reach, a, m.round); bump(reach, b, m.round);
      bump(occ, m.id, a); bump(occ, m.id, b);
      let w;
      if (m.winner && m.a === a && m.b === b) w = m.winner;
      else w = rng.next() < pWin(a, b, m.round, sessionOf(m.scheduled_utc)) ? a : b;
      winnerOf[m.id] = w;
      if (m.round === 'F') bump(reach, w, 'W');
    }
  }
  const players = {};
  for (const [pid, r] of Object.entries(reach)) {
    players[pid] = Object.fromEntries([...ROUND_ORDER, 'W'].map((k) => [k, +(((r[k] || 0) / n).toFixed(4))]));
  }
  const matches = {};
  for (const [mid, o] of Object.entries(occ)) {
    matches[mid] = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +(v / n).toFixed(4)])
      .filter(([, v]) => v >= 0.001).sort((x, y) => y[1] - x[1]).slice(0, 16));
  }
  return { n, pressure, players, matches };
}

/** 'tarde' (sesión de las 12:30 UTC) o 'noche' (19:00 UTC) a partir de la hora UTC del partido. */
export function sessionOf(utc) {
  if (!utc) return null;
  const h = new Date(utc).getUTCHours();
  return h < 18 ? 'tarde' : 'noche';
}
