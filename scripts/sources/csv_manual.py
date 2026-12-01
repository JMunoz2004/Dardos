"""Carga manual de partidos desde CSV (plan B fiable para cualquier fuente).

Pon uno o varios CSV en manual/matches/*.csv con estas columnas (las de estadísticas
son opcionales; deja la celda vacía si no la tienes):

date,event,tier,round,format_type,best_of,p1,p2,score1,score2,
avg1,avg2,first9_1,first9_2,co_pct1,co_pct2,dbl_hit1,dbl_att1,dbl_hit2,dbl_att2,
s180_1,s180_2,s140_1,s140_2,s100_1,s100_2,hi_co1,hi_co2,co100_1,co100_2,
legs_throw1,legs_won_throw1,legs_won_break1,legs_throw2,legs_won_throw2,legs_won_break2,
md_hit1,md_att1,md_hit2,md_att2,decider,comeback

tier: worlds | tv_major | euro_tour | floor | other
round: R1, R2, R3, R4, QF, SF, F (o L128/L64/L32 en torneos de suelo)
format_type: sets | legs     decider: 1 si llegó al set/leg decisivo
comeback: 1 o 2 si ese jugador ganó yendo por detrás en algún momento
"""
from __future__ import annotations

from pathlib import Path

from lib.common import MANUAL, read_csv, slugify, to_float, to_int

FIELDS = {"avg": "avg", "first9": "first9_", "checkout_pct": "co_pct", "s180": "s180_", "s140": "s140_",
          "s100": "s100_", "highest_co": "hi_co", "co_100plus": "co100_", "legs_throw": "legs_throw",
          "legs_won_throw": "legs_won_throw", "legs_won_break": "legs_won_break"}
INTS = {"s180", "s140", "s100", "highest_co", "co_100plus", "legs_throw", "legs_won_throw", "legs_won_break"}


def _stats(r: dict, i: int) -> dict:
    out = {}
    for key, col in FIELDS.items():
        v = r.get(f"{col}{i}")
        v = to_int(v) if key in INTS else to_float(v)
        if v is not None:
            out[key] = v
    h, a = to_int(r.get(f"dbl_hit{i}")), to_int(r.get(f"dbl_att{i}"))
    if h is not None and a:
        out["doubles_hit"], out["doubles_att"] = h, a
    return out


def load(folder: Path = MANUAL / "matches") -> list[dict]:
    out = []
    for f in sorted(folder.glob("*.csv")):
        for n, r in enumerate(read_csv(f)):
            if not r.get("p1") or not r.get("p2") or not r.get("date"):
                continue
            p1, p2 = slugify(r["p1"]), slugify(r["p2"])
            s1, s2 = to_int(r.get("score1")), to_int(r.get("score2"))
            if s1 is None or s2 is None:
                continue
            md = {}
            for i, side in ((1, "p1"), (2, "p2")):
                h, a = to_int(r.get(f"md_hit{i}")), to_int(r.get(f"md_att{i}"))
                if a:
                    md[side] = [h or 0, a]
            cb = r.get("comeback")
            out.append({
                "id": f"csv_{f.stem}_{n}", "date": r["date"][:10], "event": r.get("event") or None,
                "tier": r.get("tier") or "other", "round": r.get("round") or None,
                "format": {"type": r.get("format_type") or "legs", "best_of": to_int(r.get("best_of")) or None},
                "p1": p1, "p2": p2, "names": {p1: r["p1"], p2: r["p2"]},
                "score": [s1, s2], "winner": p1 if s1 > s2 else p2,
                "stats": {"p1": _stats(r, 1), "p2": _stats(r, 2)},
                "pressure": {"decider": r.get("decider") in ("1", "true", "sí", "si"),
                             **({"md": md} if md else {}),
                             **({"comeback": "p1" if cb == "1" else "p2"} if cb in ("1", "2") else {})},
                "source": f"csv:{f.name}",
            })
    return out
