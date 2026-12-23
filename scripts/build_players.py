"""Construye data/players.json (fichas + índice de presión), data/h2h.json y
data/player_matches/<id>.json a partir de:

  - data/draw.json              plantilla de los 128 jugadores del Mundial
  - manual/players_meta.csv     país, ranking, apodo
  - data/matches.json           histórico de partidos (generado por fetch_history.py o CSV)
  - data/results.json           resultados del Mundial en curso (se suman al histórico)
  - manual/player_stats.csv     estadísticas cargadas a mano (rellenan huecos o sobrescriben)

Pondera más lo reciente: peso = max(suelo, 0.5 ** (días / vida_media)).

Uso:
    python scripts/build_players.py
    python scripts/build_players.py --cutoff 2025-12-10 --out data/snapshots/players_2026.json   # para backtest
"""
from __future__ import annotations

import argparse
import math
from collections import defaultdict
from datetime import date, datetime, timedelta

from lib.common import (DATA, MANUAL, log, now_utc, read_csv, read_json, slugify, to_float,
                        to_int, write_json)

HIGH_TIERS = {"worlds", "tv_major"}
LOW_TIERS = {"floor", "euro_tour"}
LATE_ROUNDS = {"QF", "SF", "F"}
EARLY_ROUNDS = {"R1", "R2", "L256", "L128", "L64", "L32"}
BETA = 0.09                    # logit de leg por punto de "rating"
DP_PER_POINT = BETA * 0.25     # ≈ pp de prob. de leg por punto de media (pendiente en p=0.5)
COMPONENT_WEIGHTS = {
    "tv_vs_floor": 0.25, "late_vs_early": 0.15, "deciders": 0.20, "match_darts": 0.15,
    "comebacks": 0.05, "vs_top16": 0.10, "ally_pally": 0.10,
}


def d(s: str) -> date:
    return datetime.strptime(s[:10], "%Y-%m-%d").date()


def wmean(pairs):
    num = sum(v * w for v, w in pairs if v is not None)
    den = sum(w for v, w in pairs if v is not None)
    return num / den if den > 0 else None


def blend(pairs, prior, k):
    num = sum(v * w for v, w in pairs)
    den = sum(w for _, w in pairs)
    if prior is None:
        return num / den if den else None
    return (num + prior * k) / (den + k)


def mean(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


def r1(x, nd=1):
    return None if x is None else round(x, nd)


def worlds_edition(dt: date) -> int:
    """El Mundial que empieza en diciembre de 2025 es la edición 2026."""
    return dt.year + 1 if dt.month >= 11 else dt.year


# ---------------------------------------------------------------------------
# Carga de partidos (histórico + Mundial en curso)
# ---------------------------------------------------------------------------

def resolve_bracket(draw: dict, results: dict) -> dict:
    """Devuelve {match_id: (a, b)} con los jugadores conocidos de cada partido."""
    by_id = {m["id"]: m for m in draw["matches"]}
    res = results.get("results", {})
    cache: dict[str, tuple] = {}

    def winner(mid):
        a, b = players(mid)
        r = res.get(mid)
        if not r or not a or not b:
            return None
        if r.get("winner") in (a, b):
            return r["winner"]
        if r.get("winner") == "a":
            return a
        if r.get("winner") == "b":
            return b
        sa, sb = r["score"]
        return a if sa > sb else b if sb > sa else None

    def players(mid):
        if mid in cache:
            return cache[mid]
        m = by_id[mid]
        out = (m.get("a"), m.get("b")) if m["round"] == "R1" else (winner(m["from"][0]), winner(m["from"][1]))
        cache[mid] = out
        return out

    return {mid: players(mid) for mid in by_id}


def session_of(utc: str | None) -> str | None:
    """Sesión del Mundial a partir de la hora UTC: tarde (12:30) o noche (19:00)."""
    if not utc or len(utc) < 13:
        return None
    return "tarde" if int(utc[11:13]) < 18 else "noche"


def current_worlds_matches(draw, results, config) -> list[dict]:
    if not draw:
        return []
    schedule = (read_json(DATA / "schedule.json", {"matches": {}}) or {}).get("matches", {})
    pairs = resolve_bracket(draw, results)
    by_id = {m["id"]: m for m in draw["matches"]}
    rounds = {r["id"]: r for r in config["rounds"]}
    out = []
    for mid, r in results.get("results", {}).items():
        a, b = pairs.get(mid, (None, None))
        if not a or not b or r.get("walkover"):
            continue
        m = by_id[mid]
        start = r.get("start_utc") or m.get("scheduled_utc") or schedule.get(mid)
        date_s = (start or rounds[m["round"]]["dates"][0])[:10]
        st = r.get("stats", {})
        sa, sb = r["score"]
        out.append({
            "id": f"wc{config['edition'][-2:]}_{mid}", "date": date_s, "event": f"Mundial {config['edition']}",
            "tier": "worlds", "round": m["round"],
            "format": {"type": "sets", "best_of": rounds[m["round"]]["best_of_sets"]},
            "p1": a, "p2": b, "score": [sa, sb], "winner": a if sa > sb else b,
            "stats": {"p1": st.get("a", {}), "p2": st.get("b", {})},
            "pressure": {"decider": max(sa, sb) == min(sa, sb) + 1 and max(sa, sb) * 2 - 1 == rounds[m["round"]]["best_of_sets"]},
            "session": session_of(start),
            "source": r.get("source", "results.json"),
        })
    return out


# ---------------------------------------------------------------------------
# Estadísticas
# ---------------------------------------------------------------------------

def side(m, pid):
    return "p1" if m["p1"] == pid else "p2"


def other(s):
    return "p2" if s == "p1" else "p1"


def prior_avg(info: dict, priors: dict) -> float:
    seed = info.get("seed")
    if seed:
        return priors["seed_top_avg"] - (seed - 1) / 31 * (priors["seed_top_avg"] - priors["seed_bottom_avg"])
    if info.get("category") == "qualifier":
        return priors["qualifier_avg"]
    return priors["ranked_avg"]


def player_stats(pid, ms, ref: date, hist_cfg, prior: float | None = None) -> dict | None:
    rows = []
    for m in ms:
        s = side(m, pid)
        st = (m.get("stats") or {}).get(s) or {}
        rows.append((m, s, st))
    with_avg = [(m, s, st) for m, s, st in rows if st.get("avg")]
    if len(with_avg) < hist_cfg.get("min_avg_matches", 5):
        return None

    hl, floor = hist_cfg["recency_half_life_days"], hist_cfg["recency_floor_weight"]

    def w(m):
        age = (ref - d(m["date"])).days
        return max(floor, 0.5 ** (max(age, 0) / hl))

    def avg_since(days=None, pred=lambda m: True):
        sel = [(st["avg"], 1.0) for m, s, st in with_avg
               if pred(m) and (days is None or (ref - d(m["date"])).days <= days)]
        return r1(mean([v for v, _ in sel])) if sel else None

    def tot(key):
        vals = [st.get(key) for _, _, st in rows if st.get(key) is not None]
        return sum(vals) if vals else None

    legs_played = sum((sum(m["legs_total"]) if m.get("legs_total") else 0) for m in ms) or None
    legs_won = tot("legs_won")
    if legs_played is None:
        legs_played = tot("legs_played")
    dh, da = tot("doubles_hit"), tot("doubles_att")

    def per_leg(key):
        t = tot(key)
        return r1(t / legs_played, 3) if t is not None and legs_played else None

    lt, lwt, lwb = tot("legs_throw"), tot("legs_won_throw"), tot("legs_won_break")
    opp_throw = (legs_played - lt) if (legs_played and lt is not None) else None
    return {
        "avg": {
            # media ponderada por recencia, encogida hacia el prior según el peso reciente:
            # con pocos partidos recientes, manda la estimación por ranking/cabeza de serie
            "weighted": r1(blend([(st["avg"], w(m)) for m, s, st in with_avg], prior, hist_cfg.get("prior_matches", 3)), 2),
            "recent_weight": r1(sum(w(m) for m, s, st in with_avg), 2),
            "all": avg_since(),
            "m3": avg_since(92), "m6": avg_since(183), "m12": avg_since(365),
            "worlds": avg_since(pred=lambda m: m.get("tier") == "worlds"),
            "sets": avg_since(pred=lambda m: (m.get("format") or {}).get("type") == "sets"),
        },
        "first9": r1(wmean([(st.get("first9"), w(m)) for m, s, st in rows])),
        "checkout_pct": r1(wmean([(st.get("checkout_pct"), w(m)) for m, s, st in rows])),
        "doubles_pct": r1(100 * dh / da) if dh is not None and da else None,
        "per_leg": {"s180": per_leg("s180"), "s140": per_leg("s140"), "s100": per_leg("s100")},
        "highest_co": max([st.get("highest_co") or 0 for _, _, st in rows]) or None,
        "co_100plus": tot("co_100plus"), "co_170": tot("co_170"), "bull_finishes": tot("bull_finishes"),
        "hold_pct": r1(100 * lwt / lt) if lwt is not None and lt else None,
        "break_pct": r1(100 * lwb / opp_throw) if lwb is not None and opp_throw else None,
        "legs_12_or_less": tot("legs_12"), "nine_darters": tot("nine"),
        "avg_vol_raw": ewma_vol(with_avg),
        "legs_played": legs_played, "legs_won": legs_won, "matches": len(ms), "matches_with_avg": len(with_avg),
        "source": "histórico" if len(with_avg) >= 5 else "pocos datos",
    }


def ewma_vol(with_avg, lam=0.94):
    """Volatilidad tipo RiskMetrics (EWMA, caso particular de GARCH) de las medias del jugador:
    residuo = media del partido − media de sus 15 partidos anteriores; varianza exponencial."""
    vals = [st["avg"] for m, s, st in sorted(with_avg, key=lambda x: x[0]["date"])]
    if len(vals) < 6:
        return None
    var, n = None, 0
    for i in range(5, len(vals)):
        prev = vals[max(0, i - 15):i]
        r = vals[i] - sum(prev) / len(prev)
        var = r * r if var is None else lam * var + (1 - lam) * r * r
        n += 1
    return {"sd": round(math.sqrt(var), 3), "n": n}


def session_stats(pid, ms, k=3, cap=2.0):
    """Media por sesión (tarde/noche) y efecto encogido: solo cuenta si ha jugado en las dos.
    efecto_tarde = peso · (media_tarde − media_noche) / 2, con peso = n_ef / (n_ef + k)."""
    by = {"tarde": [], "noche": []}
    for m in ms:
        ses = m.get("session")
        st = (m.get("stats") or {}).get(side(m, pid)) or {}
        if ses in by and st.get("avg"):
            by[ses].append(st["avg"])
    if not by["tarde"] and not by["noche"]:
        return None
    out = {s_: {"n": len(v), "avg": r1(mean(v), 2) if v else None, "effect": 0.0} for s_, v in by.items()}
    nt, nn = len(by["tarde"]), len(by["noche"])
    if nt and nn:
        n_ef = nt * nn / (nt + nn)
        w = n_ef / (n_ef + k)
        e = max(-cap, min(cap, w * (mean(by["tarde"]) - mean(by["noche"])) / 2))
        out["tarde"]["effect"], out["noche"]["effect"] = round(e, 3), round(-e, 3)
        out["weight"] = round(w, 3)
    return out


def manual_stats(row: dict) -> dict:
    f = to_float
    return {
        "avg": {"weighted": f(row.get("avg_m6")) or f(row.get("avg_all")), "all": f(row.get("avg_all")),
                "m3": f(row.get("avg_m3")), "m6": f(row.get("avg_m6")), "m12": f(row.get("avg_m12")),
                "worlds": f(row.get("avg_worlds")), "sets": f(row.get("avg_sets"))},
        "first9": f(row.get("first9")), "checkout_pct": f(row.get("checkout_pct")),
        "doubles_pct": f(row.get("doubles_pct")),
        "per_leg": {"s180": f(row.get("s180_per_leg")), "s140": f(row.get("s140_per_leg")),
                    "s100": f(row.get("s100_per_leg"))},
        "highest_co": to_int(row.get("highest_co")), "co_100plus": to_int(row.get("co_100plus")),
        "co_170": to_int(row.get("co_170")), "bull_finishes": to_int(row.get("bull_finishes")),
        "hold_pct": f(row.get("hold_pct")), "break_pct": f(row.get("break_pct")),
        "legs_12_or_less": to_int(row.get("legs_12_or_less")), "nine_darters": to_int(row.get("nine_darters")),
        "legs_played": to_int(row.get("legs_played")), "legs_won": to_int(row.get("legs_won")),
        "matches": to_int(row.get("matches")), "source": row.get("source") or "manual",
    }


def merge(base, extra, override=False):
    """Rellena huecos de base con extra (o sobrescribe si override)."""
    if base is None:
        return extra
    if extra is None:
        return base
    out = dict(base)
    for k, v in extra.items():
        if isinstance(v, dict):
            out[k] = merge(out.get(k) or {}, v, override)
        elif v is not None and (override or out.get(k) is None):
            out[k] = v
    return out


# ---------------------------------------------------------------------------
# Índice de presión
# ---------------------------------------------------------------------------

def rating_of(st):
    if not st or st.get("avg") is None:
        return None
    co = st.get("checkout_pct")
    return st["avg"] + (0.25 * (co - 40) if co is not None else 0)


def pressure_for(pid, ms, baselines, top16, k) -> dict:
    """Componentes en 'puntos de probabilidad de ganar un leg' (0.01 = 1 pp)."""
    resid_rows = []  # (match, residuo de rating frente a su nivel en los 365 días previos)
    hist = sorted(ms, key=lambda m: m["date"])
    for i, m in enumerate(hist):
        st = (m.get("stats") or {}).get(side(m, pid)) or {}
        r = rating_of(st)
        if r is None:
            continue
        lo = d(m["date"]) - timedelta(days=365)
        prev = [rating_of(((x.get("stats") or {}).get(side(x, pid)) or {})) for x in hist[:i] if d(x["date"]) >= lo]
        prev = [p for p in prev if p is not None]
        base = mean(prev) if len(prev) >= 5 else baselines.get(pid)
        if base is not None:
            resid_rows.append((m, r - base, st))

    comps = {}

    def diff_comp(name, hi_pred, lo_pred):
        hi = [x for m, x, _ in resid_rows if hi_pred(m)]
        lo = [x for m, x, _ in resid_rows if lo_pred(m)]
        if hi and lo:
            delta = mean(hi) - mean(lo)
            comps[name] = {"delta_rating": r1(delta, 2), "value": delta * DP_PER_POINT, "n": len(hi),
                           "n_ref": len(lo)}

    diff_comp("tv_vs_floor", lambda m: m.get("tier") in HIGH_TIERS, lambda m: m.get("tier") in LOW_TIERS)
    diff_comp("late_vs_early", lambda m: m.get("round") in LATE_ROUNDS, lambda m: m.get("round") in EARLY_ROUNDS)
    diff_comp("vs_top16", lambda m: m[other(side(m, pid))] in top16, lambda m: m[other(side(m, pid))] not in top16)
    diff_comp("ally_pally", lambda m: m.get("tier") == "worlds", lambda m: m.get("tier") != "worlds")

    # Partidos que llegan al set/leg decisivo: victorias reales frente a esperadas
    dec = [m for m in ms if (m.get("pressure") or {}).get("decider")]
    if dec:
        exp = 0.0
        for m in dec:
            me, op = baselines.get(pid), baselines.get(m[other(side(m, pid))])
            exp += 1 / (1 + math.exp(-BETA * ((me or 90) - (op or 90))))
        wins = sum(1 for m in dec if m.get("winner") == pid)
        comps["deciders"] = {"win_pct": r1(100 * wins / len(dec)), "expected_pct": r1(100 * exp / len(dec)),
                             "value": (wins - exp) / len(dec) * 0.5, "n": len(dec)}

    # Dardos de partido
    hit = att = opp_hit = opp_att = 0
    co_ref = []
    for m in ms:
        md = (m.get("pressure") or {}).get("md") or {}
        s = side(m, pid)
        if s in md:
            hit += md[s][0]; att += md[s][1]
        if other(s) in md:
            opp_hit += md[other(s)][0]; opp_att += md[other(s)][1]
        co = ((m.get("stats") or {}).get(s) or {}).get("checkout_pct")
        if co is not None:
            co_ref.append(co)
    if att >= 5:
        conv = hit / att
        ref = (mean(co_ref) or 38) / 100
        comps["match_darts"] = {"conv_pct": r1(100 * conv), "ref_checkout_pct": r1(100 * ref),
                                "saved_pct": r1(100 * (1 - opp_hit / opp_att)) if opp_att else None,
                                "value": (conv - ref) * 0.5, "n": att}

    # Remontadas
    cb = sum(1 for m in ms if (m.get("pressure") or {}).get("comeback") == side(m, pid))
    bl = sum(1 for m in ms if (m.get("pressure") or {}).get("blown") == side(m, pid))
    if cb + bl >= 3:
        comps["comebacks"] = {"won_from_behind": cb, "lost_from_ahead": bl,
                              "value": (cb - bl) / (cb + bl) * 0.02, "n": cb + bl}

    # Diferencia alta/baja presión (para mostrar)
    hi = [st for m, _, st in resid_rows if m.get("tier") in HIGH_TIERS or m.get("round") in LATE_ROUNDS]
    lo = [st for m, _, st in resid_rows if m.get("tier") in LOW_TIERS and m.get("round") not in LATE_ROUNDS]
    high_low = None
    if hi and lo:
        high_low = {"avg_high": r1(mean([s.get("avg") for s in hi])), "avg_low": r1(mean([s.get("avg") for s in lo])),
                    "co_high": r1(mean([s.get("checkout_pct") for s in hi])),
                    "co_low": r1(mean([s.get("checkout_pct") for s in lo])), "n_high": len(hi), "n_low": len(lo)}

    if not comps:
        return {"index": 0.0, "raw": 0.0, "n_high": 0, "components": {}, "high_low": high_low,
                "note": "Sin muestra suficiente: índice neutro (0)."}
    wsum = sum(COMPONENT_WEIGHTS[c] for c in comps)
    raw = sum(COMPONENT_WEIGHTS[c] * comps[c]["value"] for c in comps) / wsum
    n_high = len({m["id"] for m in ms if m.get("tier") in HIGH_TIERS or m.get("round") in LATE_ROUNDS
                  or (m.get("pressure") or {}).get("decider")})
    shrink = n_high / (n_high + k)
    idx = max(-0.05, min(0.05, raw * shrink))
    for c in comps.values():
        c["value"] = round(c["value"], 4)
    return {"index": round(idx, 4), "raw": round(raw, 4), "shrink": round(shrink, 3), "n_high": n_high,
            "components": comps, "high_low": high_low}


# ---------------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cutoff", help="YYYY-MM-DD: solo partidos anteriores (snapshot para backtest)")
    ap.add_argument("--out", default=str(DATA / "players.json"))
    ap.add_argument("--use-draw", action="store_true", help="con --cutoff: plantilla = los 128 del cuadro")
    args = ap.parse_args()

    config = read_json(DATA / "config.json")
    hist_cfg, k = config["history"], config["model"]["pressure_shrinkage_k"]
    draw = read_json(DATA / "draw.json", {})
    results = read_json(DATA / "results.json", {"results": {}})
    meta_rows = {slugify(r["name"]): r for r in read_csv(MANUAL / "players_meta.csv")}
    manual_rows = {slugify(r["name"]): r for r in read_csv(MANUAL / "player_stats.csv")}
    matches = (read_json(DATA / "matches.json", {"matches": []}) or {}).get("matches", [])

    if args.cutoff:
        ref = d(args.cutoff)
        matches = [m for m in matches if d(m["date"]) < ref]
        roster = {}
        if args.use_draw:
            roster = dict(draw.get("players", {}))
        else:
            for m in matches:
                for p in (m["p1"], m["p2"]):
                    roster.setdefault(p, {"name": m.get("names", {}).get(p, p)})
        manual_rows = {}
    else:
        ref = date.today()
        matches = matches + current_worlds_matches(draw, results, config)
        roster = dict(draw.get("players", {}))

    by_player = defaultdict(list)
    for m in matches:
        by_player[m["p1"]].append(m)
        by_player[m["p2"]].append(m)

    baselines = {}
    for pid, ms in by_player.items():
        vals = [rating_of(((m.get("stats") or {}).get(side(m, pid)) or {})) for m in ms]
        vals = [v for v in vals if v is not None]
        if vals:
            baselines[pid] = mean(vals[-60:])

    top16 = {pid for pid, r in meta_rows.items() if to_int(r.get("oom_rank")) and to_int(r["oom_rank"]) <= 16}

    out_players = []
    h2h = defaultdict(lambda: {"w": [0, 0], "last": []})
    for pid, info in roster.items():
        meta = meta_rows.get(pid, {})
        ms = sorted(by_player.get(pid, []), key=lambda m: m["date"])
        stats = player_stats(pid, ms, ref, hist_cfg, prior_avg(info, config["model"]["priors"]))
        man = manual_rows.get(pid)
        if man and stats and man.get("source") == "ejemplo":
            man = None  # los valores de ejemplo solo sirven mientras no haya histórico real
        if man:
            mstats = manual_stats(man)
            stats = merge(stats, mstats, override=(man.get("source") == "override"))

        if stats:
            sess = session_stats(pid, ms, config["model"].get("session_shrinkage_k", 3))
            if sess:
                stats["session"] = sess
        pressure = pressure_for(pid, ms, baselines, top16, k)
        if man and man.get("pressure_raw") and not pressure["components"]:
            raw, n = float(man["pressure_raw"]), int(man.get("pressure_n") or 0)
            shrink = n / (n + k)
            pressure = {"index": round(max(-0.05, min(0.05, raw * shrink)), 4), "raw": raw,
                        "shrink": round(shrink, 3), "n_high": n, "components": {},
                        "high_low": None, "note": f"Valor cargado a mano ({man.get('source')})."}

        results_list = [("W" if m.get("winner") == pid else "L") for m in ms if m.get("winner")]
        a = stats["avg"] if stats else {}
        form = {"last10": results_list[-10:][::-1],
                "trend_avg_3m": r1(a["m3"] - a["m12"], 2) if a.get("m3") and a.get("m12") else None}

        months = defaultdict(list)
        for m in ms:
            st = (m.get("stats") or {}).get(side(m, pid)) or {}
            if st.get("avg"):
                months[m["date"][:7]].append((st["avg"], st.get("checkout_pct")))
        series = [{"month": mo, "avg": r1(mean([x[0] for x in v])), "co_pct": r1(mean([x[1] for x in v])),
                   "n": len(v)} for mo, v in sorted(months.items())][-36:]

        wh = defaultdict(list)
        for m in ms:
            if m.get("tier") == "worlds":
                wh[worlds_edition(d(m["date"]))].append(m)
        order = ["R1", "R2", "R3", "R4", "QF", "SF", "F"]
        worlds_history = []
        for yr, lst in sorted(wh.items(), reverse=True):
            lst.sort(key=lambda m: order.index(m["round"]) if m.get("round") in order else 0)
            last = lst[-1]
            reached = last.get("round")
            if reached == "F" and last.get("winner") == pid:
                reached = "Campeón"
            worlds_history.append({"year": yr, "reached": reached, "matches": [
                {"round": m.get("round"), "opp": m[other(side(m, pid))],
                 "score": m["score"] if side(m, pid) == "p1" else m["score"][::-1],
                 "won": m.get("winner") == pid,
                 "avg": ((m.get("stats") or {}).get(side(m, pid)) or {}).get("avg")} for m in lst]})

        for m in ms:
            o = m[other(side(m, pid))]
            if o in roster and pid < o:
                key = f"{pid}|{o}"
                h2h[key]["w"][0 if m.get("winner") == pid else 1] += 1
                h2h[key]["last"].append({"date": m["date"], "event": m.get("event"),
                                         "score": m["score"] if side(m, pid) == "p1" else m["score"][::-1],
                                         "winner": m.get("winner")})

        out_players.append({
            "id": pid, "name": info.get("name") or meta.get("name") or pid,
            "country": meta.get("country") or None, "nickname": meta.get("nickname") or None,
            "oom_rank": to_int(meta.get("oom_rank")), "seed": info.get("seed"),
            "category": info.get("category"),
            "data_quality": (stats or {}).get("source") or "sin datos",
            "stats": stats, "form": form, "series": series,
            "worlds_history": worlds_history, "pressure": pressure,
        })

        if not args.cutoff:
            recent = [{"id": m["id"], "date": m["date"], "event": m.get("event"), "tier": m.get("tier"),
                       "round": m.get("round"), "opp": m[other(side(m, pid))],
                       "score": m["score"] if side(m, pid) == "p1" else m["score"][::-1],
                       "won": m.get("winner") == pid,
                       "stats": (m.get("stats") or {}).get(side(m, pid)) or {}} for m in ms[-250:]][::-1]
            write_json(DATA / "player_matches" / f"{pid}.json", {"id": pid, "matches": recent}, compact=True)

    # Volatilidad: encoger cada jugador hacia la media de la población según su nº de residuos
    vols = [p["stats"]["avg_vol_raw"] for p in out_players if p.get("stats") and p["stats"].get("avg_vol_raw")]
    pop_vol = math.sqrt(sum(v["sd"] ** 2 * v["n"] for v in vols) / sum(v["n"] for v in vols)) if vols else None
    for pl in out_players:
        st = pl.get("stats")
        if not st:
            continue
        raw = st.pop("avg_vol_raw", None)
        if pop_vol and raw:
            k = 20
            st["avg_vol"] = round(math.sqrt((raw["n"] * raw["sd"] ** 2 + k * pop_vol ** 2) / (raw["n"] + k)), 3)
            st["avg_vol_n"] = raw["n"]

    if args.cutoff and not out_players:
        log(f"snapshot {args.cutoff}: no hay partidos anteriores, se omite")
        return
    out_players.sort(key=lambda p: (p["seed"] or 999, p["oom_rank"] or 999, p["name"]))
    payload = {"generated_utc": now_utc(), "reference_date": ref.isoformat(), "avg_vol_pop": round(pop_vol, 3) if pop_vol else None,
               "n_matches_history": len(matches), "players": out_players}
    changed = write_json(__import__("pathlib").Path(args.out), payload, schema="players")
    if not args.cutoff:
        for v in h2h.values():
            v["last"] = sorted(v["last"], key=lambda x: x["date"], reverse=True)[:10]
        write_json(DATA / "h2h.json", dict(sorted(h2h.items())))
    log(args.out, "actualizado" if changed else "sin cambios", f"({len(out_players)} jugadores)")


if __name__ == "__main__":
    main()
