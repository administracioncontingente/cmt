"""Fase 2: Extrae registros elegibles desde PostgreSQL usando scripts/wsj_poland_bulk_export.sql.

Flujo seguro interactivo:
  1. Solicita (o recibe vía --where) el filtro SQL adicional sobre:
       p = "Participant", m = "MedicalRecord", l = "ParticipantLogistics", e = "Event"
     (la consulta base ya incluye: e."code" = 'WSJ-2027' AND p."status" <> 'RETIRADO').
  2. Ejecuta COUNT(*) primero y muestra cuántos registros devuelve el WHERE.
  3. Pide confirmación explícita antes de generar data_to_sync.json.
  4. Aplica validación, deduplicación por record_id y detección de cambios por sha256.

Uso:
    python web_sync/02_extract_data.py
    python web_sync/02_extract_data.py --where "p.\"contingentRole\" = 'PAX'"

No modifica la base de datos.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import psycopg2
import psycopg2.extras
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from chile_postcodes import lookup_commune_postcode, normalize_geo_text

REPO_ROOT = BASE_DIR.parent
LOGS_DIR = BASE_DIR / "logs"
SCREENSHOTS_DIR = LOGS_DIR / "screenshots"
OUTPUT_PATH = BASE_DIR / "data_to_sync.json"
SKIPPED_CSV_PATH = LOGS_DIR / "skipped_validation.csv"
EXTRACT_LOG_PATH = LOGS_DIR / "extract_log.csv"
LAST_HASHES_PATH = LOGS_DIR / "last_synced_hashes.json"
POSTCODE_CACHE_PATH = LOGS_DIR / "postcode_cache.json"
BASE_SQL_PATH = REPO_ROOT / "scripts" / "wsj_poland_bulk_export.sql"

NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"
NOMINATIM_USER_AGENT = "cmt-wsj2027-web-sync/1.0 (administracioncontingente@guiasyscoutschile.cl)"
NOMINATIM_MIN_INTERVAL_SEC = 1.05
_last_nominatim_call_ts = 0.0

# Cargar primero web_sync/.env (si existe) y luego .env del proyecto raíz
load_dotenv(BASE_DIR / ".env")
load_dotenv(REPO_ROOT / ".env")

# =============================================================================
# CONFIGURACIÓN DE MAPEO Y VALIDACIÓN
# =============================================================================
# Clave única de negocio dentro de cada fila (inyectada desde eventData->>'registrationNumber')
RECORD_ID_FIELD = "Registration Number"

# Rol obligatorio en BD (nota: en la BD se almacena en singular 'Participante')
REQUIRED_CONTINGENT_ROLE = "Participante"

# Campos obligatorios dentro del payload mapeado (ajustar según los campos a sincronizar)
REQUIRED_FIELDS: list[str] = [
    "First Name",
    "Last Name",
    "Email Address / Adresse e-mail",
]

# Si se define una lista no vacía, solo se incluirán esas columnas en el payload y hash.
# Si queda vacía [], se incluyen todas las columnas retornadas por wsj_poland_bulk_export.sql.
FIELDS_TO_SYNC: list[str] = []


def _clean_postcode(value: Any) -> str:
    if value is None:
        return ""
    text = str(value).strip()
    if not text or text == "0":
        return ""
    digits = re.sub(r"\D+", "", text)
    return digits if digits and digits != "0" else ""


def _load_postcode_cache() -> dict[str, dict[str, str]]:
    if not POSTCODE_CACHE_PATH.exists():
        return {}
    try:
        with POSTCODE_CACHE_PATH.open("r", encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _save_postcode_cache(cache: dict[str, dict[str, str]]) -> None:
    tmp_path = POSTCODE_CACHE_PATH.with_suffix(".json.tmp")
    with tmp_path.open("w", encoding="utf-8") as fh:
        json.dump(cache, fh, ensure_ascii=False, indent=2, sort_keys=True)
    tmp_path.replace(POSTCODE_CACHE_PATH)


def _first_city_part(value: Any) -> str:
    if value is None:
        return ""
    text = str(value).strip()
    if not text:
        return ""
    parts = [p.strip() for p in re.split(r"\s+-\s+|,", text) if p.strip()]
    return parts[0] if parts else text


def _lookup_nominatim_postcode(
    address: str,
    city: str,
    state: str,
    cache: dict[str, dict[str, str]],
    *,
    allow_live: bool = True,
) -> tuple[str, bool]:
    """Consulta OpenStreetMap/Nominatim con caché local. Retorna (postcode, cache_dirty)."""
    query_parts = [p.strip() for p in (address, city, state, "Chile") if p and p.strip()]
    if len(query_parts) <= 1:
        return "", False

    query_text = ", ".join(query_parts)
    cache_key = normalize_geo_text(query_text)
    if cache_key in cache:
        return _clean_postcode(cache[cache_key].get("postcode")), False

    if not allow_live:
        return "", False

    global _last_nominatim_call_ts
    elapsed = time.monotonic() - _last_nominatim_call_ts
    if _last_nominatim_call_ts > 0 and elapsed < NOMINATIM_MIN_INTERVAL_SEC:
        time.sleep(NOMINATIM_MIN_INTERVAL_SEC - elapsed)

    params = urlencode(
        {
            "format": "json",
            "addressdetails": 1,
            "countrycodes": "cl",
            "limit": 1,
            "q": query_text,
        }
    )
    req = urllib.request.Request(
        f"{NOMINATIM_SEARCH_URL}?{params}",
        headers={"User-Agent": NOMINATIM_USER_AGENT},
        method="GET",
    )

    _last_nominatim_call_ts = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        raw_pc = ""
        if isinstance(payload, list) and payload:
            addr_obj = payload[0].get("address") or {}
            raw_pc = str(addr_obj.get("postcode") or "")
        postcode = _clean_postcode(raw_pc)
        cache[cache_key] = {
            "postcode": postcode,
            "source": "nominatim" if postcode else "none",
            "query": query_text,
        }
        return postcode, True
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as exc:
        print(
            f"[AVISO] Nominatim no respondió para '{query_text}': {type(exc).__name__}. "
            "Se usará el código base de la comuna.",
            file=sys.stderr,
        )
        return "", False


def _resolve_postcode(
    *,
    existing_value: Any,
    address: Any,
    city: Any,
    state: Any,
    fallback_postcode: str,
    fallback_addr: Any,
    fallback_city: Any,
    fallback_state: Any,
    cache: dict[str, dict[str, str]],
    allow_live: bool,
    stats: dict[str, int],
) -> tuple[str, bool]:
    """Jerarquía: 1) BD existente 2) Postcode del participante si coincide 3) Nominatim 4) Base comuna."""
    existing = _clean_postcode(existing_value)
    if existing:
        stats["db"] += 1
        return existing, False

    city_part = _first_city_part(city)
    state_part = _first_city_part(state)
    addr_str = str(address or "").strip()

    if fallback_postcode:
        norm_addr = normalize_geo_text(addr_str)
        norm_fb_addr = normalize_geo_text(fallback_addr)
        if norm_addr and norm_fb_addr and norm_addr == norm_fb_addr:
            stats["participant_reuse"] += 1
            return fallback_postcode, False

        norm_city = normalize_geo_text(city_part)
        fb_cities = {
            normalize_geo_text(_first_city_part(fallback_city)),
            normalize_geo_text(_first_city_part(fallback_state)),
        } - {""}
        if norm_city and norm_city in fb_cities:
            stats["participant_reuse"] += 1
            return fallback_postcode, False

    nom_pc, dirty = _lookup_nominatim_postcode(
        addr_str,
        city_part,
        state_part,
        cache,
        allow_live=allow_live,
    )
    if nom_pc:
        stats["nominatim"] += 1
        return nom_pc, dirty

    commune_pc = lookup_commune_postcode(city, state)
    if commune_pc:
        stats["commune_fallback"] += 1
        return commune_pc, dirty

    stats["missing"] += 1
    return "", dirty


def map_row_to_payload(
    row: dict[str, Any],
    *,
    postcode_cache: dict[str, dict[str, str]] | None = None,
    allow_nominatim: bool = True,
    postcode_stats: dict[str, int] | None = None,
) -> tuple[dict[str, Any], bool]:
    """Mapea una fila de la BD al payload enriqueciendo Postcode, Guardian y Emergency Contact."""
    cache = postcode_cache if postcode_cache is not None else {}
    stats = (
        postcode_stats
        if postcode_stats is not None
        else {"db": 0, "participant_reuse": 0, "nominatim": 0, "commune_fallback": 0, "missing": 0}
    )
    enriched = dict(row)
    dirty_any = False

    # 1. Postcode del participante
    pax_pc, dirty = _resolve_postcode(
        existing_value=enriched.get("Postcode"),
        address=enriched.get("Address 1"),
        city=enriched.get("City"),
        state=enriched.get("State County"),
        fallback_postcode="",
        fallback_addr="",
        fallback_city="",
        fallback_state="",
        cache=cache,
        allow_live=allow_nominatim,
        stats=stats,
    )
    enriched["Postcode"] = pax_pc
    dirty_any = dirty_any or dirty

    # 2. Guardian - Postcode
    guardian_pc, dirty = _resolve_postcode(
        existing_value=enriched.get("Guardian - Postcode"),
        address=enriched.get("Guardian - Home address 1"),
        city=enriched.get("Guardian - City"),
        state=enriched.get("Guardian - State"),
        fallback_postcode=pax_pc,
        fallback_addr=enriched.get("Address 1"),
        fallback_city=enriched.get("City"),
        fallback_state=enriched.get("State County"),
        cache=cache,
        allow_live=allow_nominatim,
        stats=stats,
    )
    enriched["Guardian - Postcode"] = guardian_pc
    dirty_any = dirty_any or dirty

    # 3. Emergency Contact - Postcode
    ec_pc, dirty = _resolve_postcode(
        existing_value=enriched.get("Emergency Contact - Postcode"),
        address=enriched.get("Emergency Contact - Address 1"),
        city=enriched.get("Emergency Contact - City"),
        state=enriched.get("Emergency Contact - State"),
        fallback_postcode=pax_pc,
        fallback_addr=enriched.get("Address 1"),
        fallback_city=enriched.get("City"),
        fallback_state=enriched.get("State County"),
        cache=cache,
        allow_live=allow_nominatim,
        stats=stats,
    )
    enriched["Emergency Contact - Postcode"] = ec_pc
    dirty_any = dirty_any or dirty

    if FIELDS_TO_SYNC:
        return {k: enriched.get(k) for k in FIELDS_TO_SYNC}, dirty_any
    return enriched, dirty_any


def validate_row(
    record_id: str,
    payload: dict[str, Any],
    raw_row: dict[str, Any],
) -> tuple[bool, str]:
    """Valida reglas de completitud mínima antes de sincronizar.

    Retorna (True, "") si el registro es válido, o (False, motivo) si se descarta.
    """
    if not record_id:
        return False, "MISSING_RECORD_ID"

    for field in REQUIRED_FIELDS:
        value = payload.get(field)
        if value is None or (isinstance(value, str) and not value.strip()):
            return False, f"MISSING_REQUIRED_FIELD:{field}"

    return True, ""


# =============================================================================
# UTILIDADES INTERNAS
# =============================================================================
def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _clean_pg_dsn(raw_url: str) -> str:
    """Elimina parámetros exclusivos de Prisma que psycopg2 no reconoce."""
    parsed = urlparse(raw_url)
    prisma_only_params = {"pgbouncer", "connection_limit", "pool_timeout", "schema"}
    query_pairs = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=True)
        if k not in prisma_only_params
    ]
    return urlunparse(parsed._replace(query=urlencode(query_pairs)))


def _get_db_dsn() -> str:
    raw = os.getenv("DIRECT_URL") or os.getenv("DATABASE_URL") or ""
    if not raw.strip():
        raise RuntimeError(
            "No se encontró DIRECT_URL ni DATABASE_URL en el entorno (.env)."
        )
    return _clean_pg_dsn(raw.strip())


def _normalize_where_clause(raw_where: str) -> str:
    cleaned = raw_where.strip().rstrip(";").strip()
    cleaned = re.sub(r"^\s*WHERE\s+", "", cleaned, flags=re.IGNORECASE)
    return cleaned


def _build_query_with_where(user_where: str) -> str:
    """Carga scripts/wsj_poland_bulk_export.sql, proyecta Registration Number e inyecta filtros."""
    if not BASE_SQL_PATH.exists():
        raise FileNotFoundError(f"No se encontró {BASE_SQL_PATH}")

    base_sql = BASE_SQL_PATH.read_text(encoding="utf-8").strip().rstrip(";")

    # 1. Filtrar siempre por estado no retirado y rol 'Participante'
    where_anchor = "AND p.\"status\" <> 'RETIRADO'"
    if where_anchor not in base_sql:
        raise RuntimeError(
            f"No se encontró el ancla '{where_anchor}' en {BASE_SQL_PATH}. "
            "Verifica la estructura del archivo SQL base."
        )

    extra_filters = [f"AND p.\"contingentRole\" = '{REQUIRED_CONTINGENT_ROLE}'"]
    where_expr = _normalize_where_clause(user_where)
    if where_expr:
        extra_filters.append(f"AND ({where_expr})")

    injected_where = where_anchor + "\n    " + "\n    ".join(extra_filters)
    base_sql = base_sql.replace(where_anchor, injected_where, 1)

    # 2. Proyectar "Registration Number" desde Participant."eventData" JSON
    select_anchor = ")\nSELECT\n"
    if select_anchor not in base_sql:
        raise RuntimeError(
            f"No se encontró el ancla del SELECT final en {BASE_SQL_PATH}."
        )
    reg_num_expr = (
        "  CASE\n"
        "    WHEN jsonb_typeof(b.\"eventData\") = 'object'\n"
        "    THEN NULLIF(TRIM(COALESCE(b.\"eventData\" ->> 'registrationNumber', '')), '')\n"
        "    ELSE NULL\n"
        "  END AS \"Registration Number\",\n"
    )
    base_sql = base_sql.replace(select_anchor, f"){chr(10)}SELECT{chr(10)}{reg_num_expr}", 1)
    return base_sql


def _normalize_value(value: Any) -> Any:
    if isinstance(value, datetime):
        return value.isoformat()
    return value


def _compute_payload_hash(payload: dict[str, Any]) -> str:
    canonical = json.dumps(
        payload,
        sort_keys=True,
        ensure_ascii=False,
        default=str,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _load_last_hashes() -> dict[str, str]:
    if not LAST_HASHES_PATH.exists():
        return {}
    with LAST_HASHES_PATH.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    return data if isinstance(data, dict) else {}


def _append_skipped_rows(rows: list[tuple[str, str, str]]) -> None:
    if not rows:
        return
    file_exists = SKIPPED_CSV_PATH.exists() and SKIPPED_CSV_PATH.stat().st_size > 0
    with SKIPPED_CSV_PATH.open("a", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        if not file_exists:
            writer.writerow(["record_id", "reason", "timestamp"])
        writer.writerows(rows)


def _append_extract_log(
    where_clause: str,
    matched_count: int,
    skipped_count: int,
    unchanged_count: int,
    ready_count: int,
    status: str,
    timestamp: str,
) -> None:
    file_exists = EXTRACT_LOG_PATH.exists() and EXTRACT_LOG_PATH.stat().st_size > 0
    with EXTRACT_LOG_PATH.open("a", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        if not file_exists:
            writer.writerow([
                "timestamp",
                "status",
                "where_clause",
                "matched_count",
                "skipped_count",
                "unchanged_count",
                "ready_count",
            ])
        writer.writerow([
            timestamp,
            status,
            where_clause or "(sin filtro adicional)",
            matched_count,
            skipped_count,
            unchanged_count,
            ready_count,
        ])


def _prompt_where_clause() -> str:
    print("\n--- Filtro SQL (WHERE) ---")
    print("La consulta base ya aplica: e.\"code\" = 'WSJ-2027' AND p.\"status\" <> 'RETIRADO' AND p.\"contingentRole\" = 'Participante'")
    print("Alias disponibles: p = \"Participant\", m = \"MedicalRecord\", l = \"ParticipantLogistics\", e = \"Event\"")
    print("Ejemplo: p.\"updatedAt\" >= '2026-12-01' AND NULLIF(TRIM(COALESCE(p.\"eventData\"->>'registrationNumber','')), '') IS NOT NULL")
    print("Deja vacío y presiona ENTER para incluir todos los Participantes no retirados.\n")
    return input("WHERE adicional> ").strip()


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Extrae registros elegibles desde wsj_poland_bulk_export.sql con confirmación previa."
    )
    parser.add_argument(
        "--where",
        type=str,
        default=None,
        help="Condición SQL adicional (sin necesidad de anteponer WHERE).",
    )
    parser.add_argument(
        "--yes",
        action="store_true",
        help="Omite la confirmación interactiva (usar solo tras validar el conteo).",
    )
    parser.add_argument(
        "--no-nominatim",
        action="store_true",
        help="Desactiva consultas en vivo a Nominatim (usa solo BD, caché y código base de comuna).",
    )
    return parser.parse_args()


def main() -> int:
    args = _parse_args()
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)

    user_where = args.where if args.where is not None else _prompt_where_clause()
    query = _build_query_with_where(user_where)
    count_query = f"SELECT COUNT(*) AS total FROM (\n{query}\n) AS wsj_export"

    dsn = _get_db_dsn()
    with psycopg2.connect(dsn) as conn:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(count_query)
            count_row = cur.fetchone()
            matched_count = int(count_row["total"]) if count_row else 0

            print("\n=== Previsualización del WHERE ===")
            print(f"Filtro aplicado:  {user_where or '(ninguno - todos los no retirados)'}")
            print(f"Registros devueltos por el WHERE: {matched_count}")

            if matched_count == 0:
                print("No hay registros que coincidan con el filtro. Saliendo sin cambios.")
                return 0

            if not args.yes:
                confirm = input(
                    f"\n¿Confirmas continuar con la extracción de estos {matched_count} registros? [s/N]: "
                ).strip().lower()
                if confirm not in {"s", "si", "sí", "y", "yes"}:
                    print("Operación cancelada por el usuario.")
                    return 0

            cur.execute(query)
            raw_rows = [dict(r) for r in cur.fetchall()]

    last_hashes = _load_last_hashes()
    postcode_cache = _load_postcode_cache()
    postcode_cache_dirty = False
    postcode_stats = {
        "db": 0,
        "participant_reuse": 0,
        "nominatim": 0,
        "commune_fallback": 0,
        "missing": 0,
    }
    run_ts = _utc_now_iso()
    seen_ids: set[str] = set()
    skipped_rows: list[tuple[str, str, str]] = []
    skipped_unchanged = 0
    to_sync: list[dict[str, Any]] = []

    for raw_row in raw_rows:
        record_id_raw = raw_row.get(RECORD_ID_FIELD)
        record_id = "" if record_id_raw is None else str(record_id_raw).strip()

        if record_id and record_id in seen_ids:
            skipped_rows.append((record_id, "DUPLICATE_RECORD_ID", run_ts))
            continue

        raw_mapped, cache_changed = map_row_to_payload(
            raw_row,
            postcode_cache=postcode_cache,
            allow_nominatim=not args.no_nominatim,
            postcode_stats=postcode_stats,
        )
        postcode_cache_dirty = postcode_cache_dirty or cache_changed
        mapped = {k: _normalize_value(v) for k, v in raw_mapped.items()}
        is_valid, reason = validate_row(record_id, mapped, raw_row)
        if not is_valid:
            skipped_rows.append((record_id or "<EMPTY>", reason, run_ts))
            continue

        seen_ids.add(record_id)
        payload_hash = _compute_payload_hash(mapped)

        if last_hashes.get(record_id) == payload_hash:
            skipped_unchanged += 1
            continue

        to_sync.append(
            {
                "record_id": record_id,
                "payload_hash": payload_hash,
                "payload": mapped,
            }
        )

    if postcode_cache_dirty:
        _save_postcode_cache(postcode_cache)

    _append_skipped_rows(skipped_rows)
    _append_extract_log(
        user_where,
        len(raw_rows),
        len(skipped_rows),
        skipped_unchanged,
        len(to_sync),
        "EXTRACTED",
        run_ts,
    )

    with OUTPUT_PATH.open("w", encoding="utf-8") as fh:
        json.dump(to_sync, fh, ensure_ascii=False, indent=2, default=str)

    print("\n=== Resumen de Extracción (02_extract_data.py) ===")
    print(f"Consultados en BD:          {len(raw_rows)}")
    print(f"Descartados por validación: {len(skipped_rows)}")
    print(f"Sin cambios por delta:      {skipped_unchanged}")
    print(f"Listos para sincronizar:    {len(to_sync)}")
    print(
        "Postcodes (BD/reuso/Nominatim/comuna/vacío): "
        f"{postcode_stats['db']}/{postcode_stats['participant_reuse']}/"
        f"{postcode_stats['nominatim']}/{postcode_stats['commune_fallback']}/"
        f"{postcode_stats['missing']}"
    )
    print(f"Salida generada:            {OUTPUT_PATH}")
    print(f"Log de extracción:          {EXTRACT_LOG_PATH}")
    if skipped_rows:
        print(f"Log de descartados:         {SKIPPED_CSV_PATH}")

    if to_sync:
        sample = [
            {
                "record_id": item["record_id"],
                "payload_hash": item["payload_hash"],
                "First Name": item["payload"].get("First Name"),
                "Last Name": item["payload"].get("Last Name"),
                "Email": item["payload"].get("Email Address / Adresse e-mail"),
                "Patrol ID": item["payload"].get("Patrol ID"),
                "total_fields": len(item["payload"]),
            }
            for item in to_sync[:2]
        ]
        print("\n=== Muestra (hasta 2 registros) ===")
        print(json.dumps(sample, ensure_ascii=False, indent=2, default=str))

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
