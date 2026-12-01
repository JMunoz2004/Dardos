"""Utilidades comunes: rutas, slugs, lectura/escritura atómica de JSON y validación."""
from __future__ import annotations

import csv
import json
import os
import re
import sys
import tempfile
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
MANUAL = ROOT / "manual"
SCHEMAS = ROOT / "schemas"
CACHE = ROOT / ".cache"


def log(*args):
    print("[dardos]", *args, file=sys.stderr, flush=True)


def now_utc() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


TRANSLIT = str.maketrans({"ł": "l", "Ł": "L", "ø": "o", "Ø": "O", "æ": "ae", "Æ": "AE", "ß": "ss", "đ": "d",
                          "Đ": "D", "ð": "d", "þ": "th", "ı": "i", "œ": "oe"})


def slugify(name: str) -> str:
    s = unicodedata.normalize("NFKD", name.translate(TRANSLIT)).encode("ascii", "ignore").decode()
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()
    return s


def read_json(path: Path, default=None):
    if not path.exists():
        return default
    with path.open(encoding="utf-8") as f:
        return json.load(f)


def read_csv(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8-sig", newline="") as f:
        return [{k.strip(): (v or "").strip() for k, v in row.items()} for row in csv.DictReader(f)]


def validate(obj, schema_name: str) -> None:
    """Valida contra schemas/<name>.schema.json. Lanza excepción si no es válido."""
    schema_path = SCHEMAS / f"{schema_name}.schema.json"
    if not schema_path.exists():
        return
    try:
        import jsonschema
    except ImportError:  # validación mínima si no está instalado
        log("aviso: jsonschema no instalado, solo se comprueba que sea JSON serializable")
        json.dumps(obj)
        return
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    jsonschema.validate(obj, schema)


STAMP_KEYS = ("generated_utc", "updated_utc")


def write_json(path: Path, obj, schema: str | None = None, compact: bool = False) -> bool:
    """Escritura atómica: valida, escribe en un temporal y renombra.
    Si solo cambiaría la marca de tiempo, no reescribe (así no hay commits vacíos).
    Devuelve True si el contenido ha cambiado."""
    if schema:
        validate(obj, schema)
    if isinstance(obj, dict) and path.exists():
        try:
            old = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(old, dict) and {k: v for k, v in old.items() if k not in STAMP_KEYS} == \
                    {k: v for k, v in obj.items() if k not in STAMP_KEYS}:
                return False
        except (ValueError, OSError):
            pass
    text = json.dumps(obj, ensure_ascii=False, indent=None if compact else 2,
                      separators=(",", ":") if compact else None)
    text += "\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return False
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    json.loads(Path(tmp).read_text(encoding="utf-8"))  # relectura de seguridad
    os.replace(tmp, path)
    return True


def to_float(v):
    try:
        return float(v) if v not in (None, "") else None
    except ValueError:
        return None


def to_int(v):
    f = to_float(v)
    return int(f) if f is not None else None


def touch_meta(**fields):
    meta_path = DATA / "meta.json"
    meta = read_json(meta_path, {}) or {}
    meta.update(fields)
    write_json(meta_path, meta)
