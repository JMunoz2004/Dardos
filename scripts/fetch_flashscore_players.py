"""Partidos recientes (con media y 180s) de los jugadores del Mundial que no tienen datos
suficientes, desde Flashscore con Playwright. Escribe manual/matches/flashscore_jugadores.csv,
que fetch_history.py carga como cualquier CSV.

AVISO: los términos de uso de Flashscore prohíben el scraping; se usa por decisión del dueño
del repo. Carga limitada: solo jugadores sin datos, máx. --max-matches partidos por jugador,
3 s entre páginas, respeta robots.txt y no camufla el navegador.

    python scripts/fetch_flashscore_players.py [--max-matches 12] [--debug]
"""
from __future__ import annotations

import argparse
import csv
import os
import re
import time

from lib.common import DATA, MANUAL, log, read_json, slugify
from lib.http import Fetcher
from sources.flashscore import EXTRACT_STATS_JS, name_key, parse_stats
from sources.html_tables import tier_of

BASE = "https://www.flashscore.es"
FIXTURES = BASE + "/dardos/mundial/mundial-pdc/partidos/"
OUT = MANUAL / "matches" / "flashscore_jugadores.csv"
FIELDS = ["date", "event", "tier", "round", "format_type", "best_of", "p1", "p2", "score1", "score2",
          "avg1", "avg2", "s180_1", "s180_2", "source_id"]

ROWS_JS = r"""
() => {
  const txt = (el) => (el ? el.innerText.trim() : null);
  const out = []; let league = null, round = null;
  const nodes = document.querySelectorAll('[class*="headerLeague__title"], .event__title, .event__round, [id^="g_"]');
  for (const n of nodes) {
    if (!n.id || !n.id.startsWith('g_')) {
      if (n.classList.contains('event__round')) round = n.innerText.trim();
      else { league = n.innerText.trim(); round = null; }
      continue;
    }
    const home = n.querySelector('.event__participant--home, .event__homeParticipant');
    const away = n.querySelector('.event__participant--away, .event__awayParticipant');
    let nums = [...n.querySelectorAll('[class*="score" i], [data-testid*="core"]')]
      .filter((e) => !e.children.length && !e.closest('[data-testid="wcl-stageTime"]') && /^\d{1,2}$/.test(e.innerText.trim()))
      .map((e) => e.innerText.trim());
    out.push({ id: n.id.split('_').pop(), league, round, home: txt(home), away: txt(away),
               sh: nums[0] ?? null, sa: nums[1] ?? null, time: txt(n.querySelector('.event__time, [data-testid="wcl-stageTime"], [class*="event__time"]')) });
  }
  return out;
}
"""
LINKS_JS = r"""
() => [...document.querySelectorAll('a[href*="/jugador/"]')].map((a) => a.getAttribute('href'))
"""
DATE_JS = r"""
() => { const e = document.querySelector('.duelParticipant__startTime, [class*="startTime"]'); return e ? e.innerText.trim() : null; }
"""


def slug_key(href: str) -> str:
    """'/jugador/van-den-herik-jamai/AbC123/' → 'vandenherik-j'."""
    parts = [p for p in href.split("/") if p]
    slug = parts[1] if len(parts) > 1 else ""
    toks = slug.split("-")
    if len(toks) < 2:
        return ""
    return "".join(toks[:-1]) + "-" + toks[-1][0]


def parse_date(s: str | None) -> str | None:
    m = re.search(r"(\d{1,2})\.(\d{1,2})\.(\d{4})", s or "")
    return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}" if m else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-matches", type=int, default=12)
    ap.add_argument("--debug", action="store_true")
    ap.add_argument("--deadline-min", type=float, default=40, help="tiempo máximo; guarda lo que haya")
    args = ap.parse_args()
    from playwright.sync_api import sync_playwright

    cfg = read_json(DATA / "config.json")
    players = read_json(DATA / "players.json")["players"]
    need_n = cfg["history"].get("min_avg_matches", 3)
    targets = {p["id"]: p["name"] for p in players
               if not p.get("stats") or (p["stats"].get("matches_with_avg") or 0) < need_n
               or p.get("data_quality") in ("sin datos", "ejemplo")}
    log(f"flashscore jugadores: {len(targets)} jugadores sin datos suficientes")
    if not targets:
        return
    f = Fetcher()
    if not f.allowed(FIXTURES):
        log("robots.txt no permite", FIXTURES)
        return

    # nombres completos conocidos (para traducir "Littler L." → "Luke Littler" y no duplicar partidos)
    from collections import defaultdict
    by_key = defaultdict(set)
    for pl in players:
        by_key[name_key(pl["name"])].add(pl["name"])
    for m in (read_json(DATA / "matches.json", {"matches": []}) or {}).get("matches", []):
        for nm in (m.get("names") or {}).values():
            by_key[name_key(nm)].add(nm)
    full_name = lambda short: next(iter(by_key[name_key(short)])) if len(by_key.get(name_key(short), ())) == 1 else short

    existing = []
    if OUT.exists():
        existing = list(csv.DictReader(OUT.open(encoding="utf-8")))
    seen = {r["source_id"] for r in existing}
    new_rows = []
    t0 = time.time()

    def save():
        if new_rows:
            OUT.parent.mkdir(parents=True, exist_ok=True)
            with OUT.open("w", encoding="utf-8", newline="") as fh:
                w = csv.DictWriter(fh, fieldnames=FIELDS)
                w.writeheader()
                w.writerows(existing + new_rows)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(locale="es-ES")

        def goto(url, wait_sel=None, timeout=30000):
            time.sleep(3)
            page.goto(url, wait_until="domcontentloaded", timeout=25000)
            for sel in ("#onetrust-reject-all-handler", "#onetrust-accept-btn-handler"):
                try:
                    if page.locator(sel).count():
                        page.locator(sel).first.click(timeout=3000)
                        break
                except Exception:  # noqa: BLE001
                    pass
            if wait_sel:
                page.wait_for_selector(wait_sel, timeout=timeout)

        # 1) partidos del Mundial → enlace a la página de cada jugador
        goto(FIXTURES, '[id^="g_"]')
        fixtures = page.evaluate(ROWS_JS)
        log(f"flashscore jugadores: {len(fixtures)} partidos en la página del Mundial")
        key_to_pid = {name_key(n): pid for pid, n in targets.items()}
        player_url = {}
        for row in fixtures:
            keys = {name_key(row.get("home") or ""), name_key(row.get("away") or "")}
            if not keys & key_to_pid.keys():
                continue
            try:
                goto(f"{BASE}/partido/{row['id']}/#/resumen-del-partido", 'a[href*="/jugador/"]', 20000)
                for href in page.evaluate(LINKS_JS):
                    k = slug_key(href)
                    if k in key_to_pid:
                        player_url[key_to_pid[k]] = BASE + href if href.startswith("/") else href
            except Exception as e:  # noqa: BLE001
                log(f"  sin enlaces en {row['id']}: {type(e).__name__}")
        log(f"flashscore jugadores: página encontrada para {len(player_url)} de {len(targets)}")
        if args.debug:
            log("DEBUG enlaces:", player_url)

        # 2) resultados de cada jugador + ficha de estadísticas de cada partido
        for pid, url in player_url.items():
            if time.time() - t0 > args.deadline_min * 60:
                log("flashscore jugadores: tiempo máximo alcanzado; se guarda lo descargado")
                break
            name = targets[pid]
            res_url = url.rstrip("/") + "/resultados/"
            if not f.allowed(res_url):
                continue
            try:
                goto(res_url, '[id^="g_"]', 20000)
                rows = page.evaluate(ROWS_JS)
            except Exception as e:  # noqa: BLE001
                log(f"  {name}: sin resultados ({type(e).__name__})")
                continue
            if args.debug:
                log("DEBUG filas", name, rows[:3])
            done = 0
            for r in rows:
                if done >= args.max_matches:
                    break
                if r["id"] in seen or r.get("sh") is None or r.get("sa") is None:
                    continue
                sh, sa = int(r["sh"]), int(r["sa"])
                if sh == sa:
                    continue
                me_home = name_key(r.get("home") or "") == name_key(name)
                me_away = name_key(r.get("away") or "") == name_key(name)
                if not (me_home or me_away):
                    continue
                try:
                    goto(f"{BASE}/partido/{r['id']}/#/resumen-del-partido/estadisticas-del-partido/0")
                    date = parse_date(page.evaluate(DATE_JS))
                    try:
                        page.wait_for_selector('[data-testid="wcl-statistics"], .stat__row', timeout=8000)
                        st = parse_stats(page.evaluate(EXTRACT_STATS_JS))
                    except Exception:  # noqa: BLE001
                        st = {"a": {}, "b": {}}
                except Exception as e:  # noqa: BLE001
                    log(f"  {name}: partido {r['id']} sin ficha ({type(e).__name__})")
                    continue
                if not date:
                    continue
                mine, theirs = ("a", "b") if me_home else ("b", "a")
                opp = r["away"] if me_home else r["home"]
                league = r.get("league") or ""
                sets = bool(re.search(r"mundial|world championship|grand prix", league, re.I))
                win = max(sh, sa)
                new_rows.append({
                    "date": date, "event": league.split(":")[-1].strip() or league, "tier": tier_of(league),
                    "round": r.get("round") or "", "format_type": "sets" if sets else "legs", "best_of": win * 2 - 1,
                    "p1": name, "p2": full_name(opp), "score1": sh if me_home else sa, "score2": sa if me_home else sh,
                    "avg1": st[mine].get("avg") or "", "avg2": st[theirs].get("avg") or "",
                    "s180_1": st[mine].get("s180") if st[mine].get("s180") is not None else "",
                    "s180_2": st[theirs].get("s180") if st[theirs].get("s180") is not None else "",
                    "source_id": r["id"],
                })
                seen.add(r["id"])
                done += 1
            log(f"  {name}: {done} partidos nuevos")
            save()
        browser.close()

    save()
    log(f"flashscore jugadores: {len(new_rows)} partidos nuevos en {OUT.name}")


if __name__ == "__main__":
    main()
