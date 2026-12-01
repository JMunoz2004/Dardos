"""Backtest: para cada Mundial con datos en matches.json crea un snapshot de jugadores
SOLO con partidos anteriores a ese Mundial y evalúa el modelo (con y sin presión).

    python scripts/backtest.py
"""
from __future__ import annotations

import subprocess
import sys
from collections import defaultdict
from pathlib import Path

from lib.common import DATA, ROOT, log, read_json

HERE = Path(__file__).resolve().parent


def main():
    matches = (read_json(DATA / "matches.json", {"matches": []}) or {}).get("matches", [])
    first = defaultdict(lambda: "9999")
    for m in matches:
        if m.get("tier") == "worlds":
            y = int(m["date"][:4]) + (1 if int(m["date"][5:7]) >= 11 else 0)
            first[y] = min(first[y], m["date"])
    for y, start in sorted(first.items()):
        out = DATA / "snapshots" / f"players_{y}.json"
        subprocess.run([sys.executable, str(HERE / "build_players.py"), "--cutoff", start, "--out", str(out)],
                       check=True, cwd=HERE)
    subprocess.run(["node", str(HERE / "backtest.mjs")], check=True, cwd=ROOT)
    log("backtest terminado")


if __name__ == "__main__":
    main()
