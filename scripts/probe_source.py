"""Sondeo de una fuente: descarga unas pocas URLs (respetando robots.txt y con pausa)
e imprime su estructura (estado, título, tablas, enlaces, formularios) para ajustar
los lectores. No guarda nada en el repo.

    python scripts/probe_source.py URL [URL...]
"""
import re
import sys

from bs4 import BeautifulSoup

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from lib.http import Fetcher  # noqa: E402

f = Fetcher()
for url in sys.argv[1:]:
    print("=" * 100, "\nURL", url)
    html = f.get(url, max_age_hours=0)
    if html is None:
        print("SIN RESPUESTA / BLOQUEADO:", f.errors[-1:] if f.errors else "")
        continue
    if "action=raw" in url:
        print("RAW len", len(html))
        print(html[:1500])
        print("-- BRACKETS", re.findall(r"\{\{\s*([^|}]*Bracket[^|}]*)", html)[:10])
        for l in sorted(set(re.findall(r"\[\[(20\d\d [^\]|#]+)", html))):
            print("   LINK", l)
        i = html.find("RD1-team01")
        if i > 0:
            print("-- SAMPLE", html[i - 200:i + 600])
        print("-- DATES", re.findall(r"\|\s*dates?\s*=\s*([^\n]*)", html)[:3])
        continue
    soup = BeautifulSoup(html, "lxml")
    print("TITLE", soup.title.get_text(strip=True) if soup.title else None, "| len", len(html))
    if re.search(r"cf-chl|challenge-platform|Just a moment", html):
        print("!! DESAFÍO ANTI-BOTS DETECTADO")
    for i, t in enumerate(soup.find_all("table")[:12]):
        rows = t.find_all("tr")
        print(f"-- TABLE {i} id={t.get('id')} class={t.get('class')} rows={len(rows)}")
        for r in rows[:4]:
            print("   ", [c.get_text(" ", strip=True)[:25] for c in r.find_all(["th", "td"])][:16])
    links = sorted({a.get("href") for a in soup.find_all("a", href=True)})
    interesting = [l for l in links if re.search(r"player|result|stat|event|match|pid=|eid=", l, re.I)]
    print("-- LINKS", len(links), "interesantes:")
    for l in interesting[:60]:
        print("   ", l)
    for fm in soup.find_all("form")[:5]:
        print("-- FORM", fm.get("action"), fm.get("method"), [(i.get("name"), i.get("type")) for i in fm.find_all(["input", "select"])][:12])
    scripts = [s.get("src") or (s.get_text()[:200].replace("\n", " ")) for s in soup.find_all("script")]
    ajax = [s for s in scripts if s and re.search(r"ajax|fetch\(|\.php\?|json", s, re.I)]
    print("-- SCRIPTS con ajax/json:", ajax[:8])
