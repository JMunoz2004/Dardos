"""Resultados (y estadísticas por partido) desde Flashscore con Playwright (Chromium headless).

AVISO: los términos de uso de Flashscore (Livesport) prohíben el scraping. Esta fuente se
añadió a petición del dueño del repo, que asume ese riesgo. Para limitar la carga:
  - una sola carga de la página de resultados por ejecución (+ "mostrar más" si hace falta);
  - fichas de estadísticas solo de partidos nuevos, con tope por ejecución y pausa entre ellas;
  - se respeta robots.txt; sin camuflar el navegador ni saltarse bloqueos: si la página no
    carga o pide verificación, se devuelve None y el pipeline pasa a la siguiente fuente.

Flashscore muestra a los jugadores como "Apellido I." (p. ej. "Van Gerwen M."); el casado con
el cuadro se hace por apellido + inicial (ver name_key).

Prueba manual:
    python scripts/sources/flashscore.py URL_RESULTADOS [--stats 3]
"""
from __future__ import annotations

import os
import re
import sys
import time
import unicodedata

EXTRACT_ROWS_JS = r"""
() => {
  const txt = (el) => (el ? el.innerText.trim() : null);
  const out = [];
  let round = null;
  const nodes = document.querySelectorAll('.event__round, [id^="g_"]');
  for (const n of nodes) {
    if (n.classList.contains('event__round')) { round = n.innerText.trim(); continue; }
    const home = n.querySelector('.event__participant--home, .event__homeParticipant');
    const away = n.querySelector('.event__participant--away, .event__awayParticipant');
    let sh = n.querySelector('.event__score--home'), sa = n.querySelector('.event__score--away');
    let shv = txt(sh), sav = txt(sa);
    if (shv == null || sav == null) {
      // marcador: hojas del DOM con un entero, en elementos de "score" que no sean la hora
      const nums = [...n.querySelectorAll('[class*="score" i], [data-testid*="core"]')]
        .filter((e) => !e.children.length && !e.closest('[data-testid="wcl-stageTime"]') && /^\d{1,2}$/.test(e.innerText.trim()))
        .map((e) => e.innerText.trim());
      if (nums.length >= 2) { shv = nums[0]; sav = nums[1]; }
    }
    out.push({ id: n.id, round, home: txt(home), away: txt(away), sh: shv, sa: sav,
               stage: txt(n.querySelector('.event__stage')),
               time: txt(n.querySelector('.event__time, [data-testid="wcl-stageTime"], [class*="event__time"]')) });
  }
  return out;
}
"""

DEBUG_ROW_JS = r"""
() => { const n = document.querySelector('[id^="g_"]');
  return n ? n.outerHTML.replace(/src="data:[^"]*"/g, '').slice(-1800) : 'nada'; }
"""

EXTRACT_STATS_JS = r"""
() => {
  const rows = [];
  for (const r of document.querySelectorAll('[data-testid="wcl-statistics"], .stat__row')) {
    const parts = r.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 3) rows.push([parts[0], parts[1], parts[parts.length - 1]]);
  }
  return rows;
}
"""

STAT_MAP = [  # (palabras clave en la categoría, clave, tipo)
    (("promedio", "average", "3 dardos", "3 darts"), "avg", float),
    (("180",), "s180", int),
    (("140",), "s140", int),
    (("100+", "más de 100", "over 100", "100 +"), "s100", int),
    (("checkout más alto", "highest checkout", "cierre más alto"), "highest_co", int),
    (("checkout", "cierres", "%"), "checkout_pct", float),
]


def name_key(name: str) -> str:
    """'Van Gerwen M.' o 'Michael van Gerwen' → 'vangerwen-m'."""
    s = unicodedata.normalize("NFKD", name.replace("ł", "l").replace("Ł", "L")).encode("ascii", "ignore").decode()
    s = re.sub(r"\(.*?\)", "", s).strip()
    toks = s.split()
    if not toks:
        return ""
    if re.fullmatch(r"[A-Za-z]\.?", toks[-1]):           # formato Flashscore: Apellido I.
        initial, surname = toks[-1][0], toks[:-1]
    else:                                                  # formato normal: Nombre Apellido
        initial, surname = toks[0][0], toks[1:] or toks[:1]
    return re.sub(r"[^a-z]", "", "".join(surname).lower()) + "-" + initial.lower()


def parse_time(txt: str | None, season_start_year: int = 2026) -> str | None:
    """'11.12. 20:00' (página en UTC) → '2026-12-11T20:00:00Z'. Diciembre = año de inicio; enero = siguiente."""
    m = re.search(r"(\d{1,2})\.(\d{1,2})\.(?:(\d{2,4}))?\s+(\d{1,2}):(\d{2})", txt or "")
    if not m:
        return None
    d, mo, y, hh, mm = m.groups()
    year = int(y) if y and len(y) == 4 else season_start_year + (1 if int(mo) < 7 else 0)
    return f"{year}-{int(mo):02d}-{int(d):02d}T{int(hh):02d}:{mm}:00Z"


def fetch_fixtures(url: str, timeout_ms: int = 45000, log=print) -> list[dict] | None:
    """Próximos partidos con su hora (UTC): [{home, away, key_pair, start_utc}]."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return None
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(locale="es-ES", timezone_id="UTC")
        try:
            page.goto(url, wait_until="domcontentloaded", timeout=timeout_ms)
            for sel in ("#onetrust-reject-all-handler", "#onetrust-accept-btn-handler"):
                if page.locator(sel).count():
                    page.locator(sel).first.click()
                    break
            page.wait_for_selector('[id^="g_"]', timeout=timeout_ms)
            raw = page.evaluate(EXTRACT_ROWS_JS)
        except Exception as e:  # noqa: BLE001
            log(f"flashscore horario: {type(e).__name__}")
            browser.close()
            return None
        browser.close()
    out = []
    for r in raw:
        t = parse_time(r.get("time"))
        if r.get("home") and r.get("away") and t:
            out.append({"home": r["home"], "away": r["away"], "start_utc": t,
                        "key_pair": (name_key(r["home"]), name_key(r["away"]))})
    log(f"flashscore horario: {len(out)} partidos programados")
    return out


def _num(v: str, kind):
    v = (v or "").replace(",", ".").replace("%", "").strip()
    m = re.search(r"\d+(?:\.\d+)?", v)
    if not m:
        return None
    try:
        return kind(float(m.group(0))) if kind is int else float(m.group(0))
    except ValueError:
        return None


def parse_stats(rows: list[list[str]]) -> dict:
    out = {"a": {}, "b": {}}
    for home, cat, away in rows:
        c = cat.lower()
        for words, key, kind in STAT_MAP:
            if any(w in c for w in words):
                if key == "checkout_pct" and "%" not in c and "%" not in home:
                    continue
                if key in out["a"]:
                    break
                out["a"][key], out["b"][key] = _num(home, kind), _num(away, kind)
                break
    return out


def fetch(url: str, want_stats: set[str] | None = None, max_stats: int = 20, timeout_ms: int = 45000,
          log=print, need_stats=None) -> list[dict] | None:
    """Devuelve [{id, round, home, away, score:[x,y], key_pair, stats?}] de partidos terminados, o None."""
    try:
        from playwright.sync_api import TimeoutError as PWTimeout, sync_playwright
    except ImportError:
        log("flashscore: Playwright no está instalado")
        return None
    rows = None
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(locale="es-ES", timezone_id="UTC")  # horas de la página en UTC
        try:
            page.goto(url, wait_until="domcontentloaded", timeout=timeout_ms)
            for sel in ("#onetrust-reject-all-handler", "#onetrust-accept-btn-handler"):
                if page.locator(sel).count():
                    page.locator(sel).first.click()
                    break
            page.wait_for_selector('[id^="g_"]', timeout=timeout_ms)
            for _ in range(12):  # "Mostrar más partidos": hasta que no aparezcan filas nuevas
                before = page.locator('[id^="g_"]').count()
                more = page.locator("a.event__more, [data-testid='wcl-buttonLink'], a, button, span").filter(
                    has_text=re.compile(r"^\s*Mostrar más( partidos)?\s*$", re.I))
                if not more.count():
                    break
                try:
                    more.first.click(timeout=5000)
                except Exception:  # noqa: BLE001
                    break
                time.sleep(2.5)
                if page.locator('[id^="g_"]').count() <= before:
                    break
            raw = page.evaluate(EXTRACT_ROWS_JS)
            if os.environ.get("FS_DEBUG"):
                log("DEBUG filas:", len(raw), raw[:3])
                log("DEBUG html (final):", page.evaluate(DEBUG_ROW_JS))
        except PWTimeout:
            log(f"flashscore: la página no cargó a tiempo o no muestra partidos ({url})")
            browser.close()
            return None
        except Exception as e:  # noqa: BLE001 — cualquier fallo → siguiente fuente
            log(f"flashscore: error {type(e).__name__}: {e}")
            browser.close()
            return None

        rows = []
        for r in raw:
            if not r.get("home") or not r.get("away") or r.get("sh") in (None, "", "-") or r.get("sa") in (None, "", "-"):
                continue
            sh, sa = _num(r["sh"], int), _num(r["sa"], int)
            if sh is None or sa is None or sh == sa:
                continue
            mid = (r.get("id") or "").split("_")[-1]
            rows.append({"id": mid, "round": r.get("round"), "home": r["home"], "away": r["away"], "score": [sh, sa],
                         "start_utc": parse_time(r.get("time")),
                         "key_pair": (name_key(r["home"]), name_key(r["away"])), "avg": [None, None]})
        log(f"flashscore: {len(rows)} partidos terminados en la página")

        done = 0
        for row in rows:
            wanted = (need_stats(row) if need_stats else (want_stats is not None and row["id"] in want_stats))
            if not wanted or done >= max_stats:
                continue
            try:
                time.sleep(3)
                page.goto(f"https://www.flashscore.es/partido/{row['id']}/#/resumen-del-partido/estadisticas-del-partido/0",
                          wait_until="domcontentloaded", timeout=timeout_ms)
                page.wait_for_selector('[data-testid="wcl-statistics"], .stat__row', timeout=20000)
                raw_st = page.evaluate(EXTRACT_STATS_JS)
                if os.environ.get("FS_DEBUG") and done == 0:
                    log("DEBUG stats:", raw_st)
                st = parse_stats(raw_st)
                if st["a"]:
                    row["stats"] = st
                    row["avg"] = [st["a"].get("avg"), st["b"].get("avg")]
                done += 1
            except Exception as e:  # noqa: BLE001
                log(f"flashscore: sin estadísticas para {row['id']} ({type(e).__name__})")
        browser.close()
    return rows


if __name__ == "__main__":
    url = sys.argv[1]
    n = int(sys.argv[sys.argv.index("--stats") + 1]) if "--stats" in sys.argv else 0
    res = fetch(url, want_stats=None, log=lambda *a: print("[flashscore]", *a))
    if res is None:
        print("SIN DATOS")
        sys.exit(0)
    for r in res[:12]:
        print(r["round"], "|", r["home"], r["score"], r["away"], "|", r["key_pair"], "| id", r["id"])
    if n:
        ids = {r["id"] for r in res[:n]}
        res2 = fetch(url, want_stats=ids, max_stats=n, log=lambda *a: print("[flashscore]", *a))
        for r in (res2 or [])[:n]:
            print("STATS", r["home"], "vs", r["away"], r.get("stats"))
