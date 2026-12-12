// Mercados: probabilidad, cuota justa y comparación con las cuotas manuales de odds.json.
// Las cuotas son DECIMALES. EV = p × cuota − 1. Valor si EV ≥ umbral (config.model.value_threshold_ev).
import { normCdf } from './model.js';

export const fair = (p) => (p > 0 ? 1 / p : Infinity);
const CO_ORDER = ['<100', '100-129', '130-149', '150-169', '170'];
const ordered = (obj) => CO_ORDER.filter((k) => obj && k in obj).map((k) => [k, obj[k]]);

/** P(X > line) a partir de una distribución discreta {valor: prob}. */
export function overFromDist(dist, line) {
  let o = 0;
  for (const [k, v] of Object.entries(dist || {})) if (+k > line) o += v;
  return o;
}

function row(market, selection, p, odds, thr) {
  const r = { market, selection, p, fair: fair(p) };
  if (odds && odds > 1) {
    r.odds = odds;
    r.implied = 1 / odds;
    r.ev = p * odds - 1;
    r.value = r.ev >= thr;
  }
  return r;
}

const lineRow = (rows, market, pOver, o, thr, label = '') => {
  rows.push(row(market, `Más de ${o.line}${label}`, pOver, o.over, thr));
  rows.push(row(market, `Menos de ${o.line}${label}`, 1 - pOver, o.under, thr));
};

/**
 * Lista de filas {market, selection, p, fair, odds?, implied?, ev?, value?}
 * con TODOS los mercados del partido; si hay cuota en odds.json se añade la comparación.
 */
export function marketRows(pred, names, odds = {}, cfg, only = null) {
  if (only) return playerOnlyRows(pred, names, odds, cfg, only);
  const thr = cfg?.model?.value_threshold_ev ?? 0.05;
  const A = names.a, B = names.b;
  const rows = [];
  rows.push(row('Ganador', A, pred.winner.a, odds.winner?.a, thr));
  rows.push(row('Ganador', B, pred.winner.b, odds.winner?.b, thr));
  for (const [k, p] of Object.entries(pred.correct_score)) {
    const [x, y] = k.split('-').map(Number);
    rows.push(row('Resultado exacto', `${x > y ? A : B} ${k}`, p, odds.correct_score?.[k], thr));
  }
  for (const t of pred.total_sets) {
    const o = odds.total_sets && odds.total_sets.line === t.line ? odds.total_sets : { line: t.line };
    lineRow(rows, 'Total de sets', t.over, o, thr);
  }
  for (const h of pred.handicap_sets) {
    const o = odds.handicap_sets && odds.handicap_sets.line === h.line ? odds.handicap_sets : {};
    rows.push(row('Hándicap de sets', `${A} −${h.line}`, h.a, o.a, thr));
    rows.push(row('Hándicap de sets', `${B} −${h.line}`, h.b, o.b, thr));
  }
  const legLines = new Set(pred.total_legs.lines.map((l) => l.line));
  if (odds.total_legs?.line) legLines.add(odds.total_legs.line);
  for (const line of [...legLines].sort((x, y) => x - y)) {
    const o = odds.total_legs?.line === line ? odds.total_legs : { line };
    lineRow(rows, 'Total de legs', overFromDist(pred.dist.legs, line), o, thr);
  }
  rows.push(row('Primer set', A, pred.first_set.a, odds.first_set?.a, thr));
  rows.push(row('Primer set', B, pred.first_set.b, odds.first_set?.b, thr));
  rows.push(row('Primer leg', A, pred.first_leg.a, odds.first_leg?.a, thr));
  rows.push(row('Primer leg', B, pred.first_leg.b, odds.first_leg?.b, thr));

  const s180Lines = (key, mk, oddKey, label) => {
    const lines = new Set(pred.s180[key].lines.map((l) => l.line));
    if (odds[oddKey]?.line) lines.add(odds[oddKey].line);
    for (const line of [...lines].sort((x, y) => x - y)) {
      const o = odds[oddKey]?.line === line ? odds[oddKey] : { line };
      lineRow(rows, mk, overFromDist(pred.dist[`s180_${key}`], line), o, thr, label);
    }
  };
  s180Lines('total', '180s del partido', 'total_180s', '');
  s180Lines('a', `180s de ${A}`, 'a_180s', '');
  s180Lines('b', `180s de ${B}`, 'b_180s', '');
  rows.push(row('Quién hace más 180s', A, pred.s180.most.a, odds.most_180s?.a, thr));
  rows.push(row('Quién hace más 180s', B, pred.s180.most.b, odds.most_180s?.b, thr));
  rows.push(row('Quién hace más 180s', 'Empate', pred.s180.most.tie, odds.most_180s?.tie, thr));

  rows.push(row('Checkout 100+ en el partido', 'Sí (cualquiera)', pred.co_100plus.any, odds.co_100plus?.yes, thr));
  rows.push(row('Checkout 170', 'Sí (cualquiera)', pred.co_170.any, odds.co_170?.yes, thr));
  rows.push(row('Cierre en bull', 'Sí (cualquiera)', pred.bull_finish.any, odds.bull_finish?.yes, thr));
  for (const [k, p] of ordered(pred.highest_co)) rows.push(row('Checkout más alto del partido', k, p, odds.highest_co?.[k], thr));
  // Por jugador: salida de 100+ y salida más alta
  for (const [side, nm] of [['a', A], ['b', B]]) {
    rows.push(row(`Salida de 100+ de ${nm}`, 'Sí', pred.co_100plus[side], odds[`co_100plus_${side}`]?.yes, thr));
    rows.push(row(`Salida de 100+ de ${nm}`, 'No', 1 - pred.co_100plus[side], odds[`co_100plus_${side}`]?.no, thr));
    const hb = pred[`highest_co_${side}`];
    if (hb) for (const [k, p] of ordered(hb)) rows.push(row(`Salida más alta de ${nm}`, k, p, odds[`highest_co_${side}`]?.[k], thr));
  }
  rows.push(row('Nueve dardos', 'Sí', pred.nine_darter, odds.nine_darter?.yes, thr));

  for (const [side, nm, key] of [['a', A, 'avg_a'], ['b', B, 'avg_b']]) {
    const av = pred.average[side];
    const lines = new Set(av.lines.map((l) => l.line));
    if (odds[key]?.line) lines.add(odds[key].line);
    for (const line of [...lines].sort((x, y) => x - y)) {
      const o = odds[key]?.line === line ? odds[key] : { line };
      const pOver = 1 - normCdf((line - av.mean) / pred.average.sd);
      lineRow(rows, `Media de ${nm}`, pOver, o, thr);
    }
  }
  return rows;
}

export function outrightRows(tourn, players, odds = {}, cfg) {
  const thr = cfg?.model?.value_threshold_ev ?? 0.05;
  return Object.entries(tourn.players)
    .map(([id, r]) => ({ ...row('Campeón', players[id]?.name || id, r.W, odds[id], thr), id }))
    .sort((x, y) => y.p - x.p);
}

/** Mercados de un solo jugador (partidos en los que el rival no tiene datos). */
function playerOnlyRows(pred, names, odds, cfg, side) {
  const thr = cfg?.model?.value_threshold_ev ?? 0.05;
  const nm = names[side];
  const key = side === 'a' ? 'a' : 'b';
  const rows = [];
  const lines = new Set(pred.s180[key].lines.map((l) => l.line));
  const ok = odds[`${key}_180s`];
  if (ok?.line) lines.add(ok.line);
  for (const line of [...lines].sort((x, y) => x - y)) {
    const o = ok?.line === line ? ok : { line };
    lineRow(rows, `180s de ${nm}`, overFromDist(pred.dist[`s180_${key}`], line), o, thr);
  }
  rows.push(row(`Salida de 100+ de ${nm}`, 'Sí', pred.co_100plus[key], odds[`co_100plus_${key}`]?.yes, thr));
  rows.push(row(`Salida de 100+ de ${nm}`, 'No', 1 - pred.co_100plus[key], odds[`co_100plus_${key}`]?.no, thr));
  const hb = pred[`highest_co_${key}`];
  if (hb) for (const [k, p] of ordered(hb)) rows.push(row(`Salida más alta de ${nm}`, k, p, odds[`highest_co_${key}`]?.[k], thr));
  rows.push(row(`Checkouts de ${nm}`, 'Algún 170', pred.co_170[key], odds[`co_170_${key}`]?.yes, thr));
  rows.push(row(`Checkouts de ${nm}`, 'Algún cierre en bull', pred.bull_finish[key], odds[`bull_finish_${key}`]?.yes, thr));
  const av = pred.average[key];
  const al = new Set(av.lines.map((l) => l.line));
  const oa = odds[`avg_${key}`];
  if (oa?.line) al.add(oa.line);
  for (const line of [...al].sort((x, y) => x - y)) {
    const o = oa?.line === line ? oa : { line };
    lineRow(rows, `Media de ${nm}`, 1 - normCdf((line - av.mean) / pred.average.sd), o, thr);
  }
  return rows;
}
