"""Descargas educadas: respeta robots.txt, pausa entre peticiones, caché en disco,
User-Agent identificable y reintentos con espera. Nunca lanza excepciones por red:
devuelve None y deja el error en el log, para que el resto del pipeline siga."""
from __future__ import annotations

import hashlib
import os
import time
import urllib.robotparser
from pathlib import Path
from urllib.parse import urlparse

import requests

from .common import CACHE, log

USER_AGENT = os.environ.get(
    "DARDOS_USER_AGENT",
    "dardos-mundial-bot/1.0 (proyecto personal sin ánimo de lucro; "
    + os.environ.get("DARDOS_CONTACT", "https://github.com/") + ")",
)
MIN_DELAY = float(os.environ.get("DARDOS_DELAY", "4"))  # segundos entre peticiones al mismo host


class Fetcher:
    def __init__(self, cache_dir: Path = CACHE / "http"):
        self.cache_dir = cache_dir
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.session = requests.Session()
        self.session.headers["User-Agent"] = USER_AGENT
        self._robots: dict[str, urllib.robotparser.RobotFileParser | None] = {}
        self._last: dict[str, float] = {}
        self.errors: list[str] = []

    def allowed(self, url: str) -> bool:
        host = urlparse(url)
        base = f"{host.scheme}://{host.netloc}"
        if base not in self._robots:
            rp = urllib.robotparser.RobotFileParser()
            try:
                r = self.session.get(base + "/robots.txt", timeout=20)
                if r.status_code >= 400:
                    rp = None  # sin robots.txt → permitido
                else:
                    rp.parse(r.text.splitlines())
            except requests.RequestException as e:
                log("robots.txt no disponible", base, e)
                rp = None
            self._robots[base] = rp
        rp = self._robots[base]
        return True if rp is None else rp.can_fetch(USER_AGENT, url)

    def get(self, url: str, max_age_hours: float = 24 * 7, params: dict | None = None) -> str | None:
        key = hashlib.sha1((url + repr(sorted((params or {}).items()))).encode()).hexdigest()
        path = self.cache_dir / f"{key}.html"
        if path.exists() and (time.time() - path.stat().st_mtime) < max_age_hours * 3600:
            return path.read_text(encoding="utf-8", errors="replace")
        if not self.allowed(url):
            msg = f"robots.txt no permite {url}: se omite"
            log(msg); self.errors.append(msg)
            return None
        host = urlparse(url).netloc
        wait = MIN_DELAY - (time.time() - self._last.get(host, 0))
        if wait > 0:
            time.sleep(wait)
        for attempt in range(3):
            try:
                self._last[host] = time.time()
                r = self.session.get(url, params=params, timeout=30)
                if r.status_code == 429 or r.status_code >= 500:
                    time.sleep(10 * (attempt + 1))
                    continue
                if r.status_code >= 400:
                    msg = f"HTTP {r.status_code} en {url}"
                    log(msg); self.errors.append(msg)
                    return None
                path.write_text(r.text, encoding="utf-8")
                return r.text
            except requests.RequestException as e:
                log("error de red", url, e)
                time.sleep(5 * (attempt + 1))
        self.errors.append(f"sin respuesta: {url}")
        return None
