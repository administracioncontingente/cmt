"""Fase 4: Sincroniza data_to_sync.json en Accredit Solutions (WSJ 2027) vía Playwright.

Interfaces principales del portal:
  - Login:                https://wsj2027.accredit-solutions.com/Registration/Account#
  - Buscador (Team):      https://wsj2027.accredit-solutions.com/Registration/Team
  - Ficha (VisitorReg):   https://wsj2027.accredit-solutions.com/Registration/Home/VisitorReg?registrationIdentifier=<ID>&IsFromPrevReg=1

Uso:
    python web_sync/03_sync_web.py --headed --limit 2 --dry-run
    python web_sync/03_sync_web.py --limit 10
    python web_sync/03_sync_web.py

No modifica la base de datos: toda la trazabilidad se guarda en web_sync/logs/.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from playwright.sync_api import Locator, Page, TimeoutError as PlaywrightTimeoutError, sync_playwright

BASE_DIR = Path(__file__).resolve().parent
AUTH_STATE_PATH = BASE_DIR / "auth_state.json"
DATA_PATH = BASE_DIR / "data_to_sync.json"
LOGS_DIR = BASE_DIR / "logs"
SCREENSHOTS_DIR = LOGS_DIR / "screenshots"
SYNC_LOG_PATH = LOGS_DIR / "sync_log.csv"
LAST_HASHES_PATH = LOGS_DIR / "last_synced_hashes.json"

# =============================================================================
# URLS DEL PORTAL DESTINO
# =============================================================================
LOGIN_URL = "https://wsj2027.accredit-solutions.com/Registration/Account#"
TEAM_SEARCH_URL = "https://wsj2027.accredit-solutions.com/Registration/Team"
VISITOR_REG_URL_TEMPLATE = (
    "https://wsj2027.accredit-solutions.com/Registration/Home/VisitorReg"
    "?registrationIdentifier={registration_identifier}&IsFromPrevReg=1"
)

# Pausa entre registros (segundos) para mantener un ritmo controlado
DELAY_BETWEEN_RECORDS_SEC = 1.5
ACTION_TIMEOUT_MS = 15_000

# =============================================================================
# SELECTORES Y MAPEO (COMPLETAR TRAS EJECUTAR `playwright codegen`)
# =============================================================================
# Comando para descubrir selectores en el buscador:
#   playwright codegen --load-storage=web_sync/auth_state.json https://wsj2027.accredit-solutions.com/Registration/Team
#
# Priorizar selectores resilientes:
#   {"by": "label", "value": "..."}
#   {"by": "role", "role": "button", "name": "..."}
#   {"by": "placeholder", "value": "..."}
#   {"by": "testid", "value": "..."}
#   {"by": "css", "value": "..."}
SELECTORS: dict[str, dict[str, Any]] = {
    # Buscador de participantes (/Registration/Team) - verificado con codegen
    "search_input": {"by": "role", "role": "spinbutton", "name": "Registration Number"},
    "search_button": {"by": "role", "role": "button", "name": "Search"},
    "edit_row_button": {"by": "role", "role": "link", "name": "View/Edit"},

    # Ficha del participante (/Registration/Home/VisitorReg) - verificado con codegen
    "form_ready_marker": {"by": "testid", "value": "visitorreg-patrol id-textbox"},
    "next_button": {"by": "role", "role": "button", "name": "Next "},
    "save_button": {},         # TODO: Botón final de guardado (Submit / Save) en el último paso del wizard
    "success_indicator": {},   # TODO: Toast, alerta o mensaje de éxito tras guardar
}

# Mapeo de campos: clave en payload (columna de wsj_poland_bulk_export.sql) -> config en UI
# Tipos soportados: "text", "select", "checkbox"
FIELD_MAPPINGS: list[dict[str, Any]] = [
    {
        "payload_key": "Patrol ID",
        "type": "text",
        "selector": {"by": "testid", "value": "visitorreg-patrol id-textbox"},
    },
    # TODO: Agregar aquí otros campos confirmados con sus data-testid / labels de VisitorReg
]

# Clave de búsqueda numérica en /Registration/Team (spinbutton "Registration Number")
SEARCH_NUMBER_KEY = "Registration Number"

# Clave opcional dentro de `payload` si el registro ya trae `registrationIdentifier`
# para navegar directo a VISITOR_REG_URL_TEMPLATE sin pasar por el buscador.
DIRECT_IDENTIFIER_KEY = "registrationIdentifier"


# =============================================================================
# UTILIDADES DE LOGS E IDEMPOTENCIA
# =============================================================================
def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe_filename(value: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", value).strip("_") or "unknown"


def _load_json_dict(path: Path) -> dict[str, str]:
    if not path.exists():
        return {}
    with path.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    return data if isinstance(data, dict) else {}


def _save_last_hashes(hashes: dict[str, str]) -> None:
    tmp_path = LAST_HASHES_PATH.with_suffix(".json.tmp")
    with tmp_path.open("w", encoding="utf-8") as fh:
        json.dump(hashes, fh, ensure_ascii=False, indent=2, sort_keys=True)
    tmp_path.replace(LAST_HASHES_PATH)


def _load_successful_sync_pairs() -> set[tuple[str, str]]:
    """Lee sync_log.csv y retorna pares (record_id, payload_hash) ya exitosos."""
    if not SYNC_LOG_PATH.exists():
        return set()
    done: set[tuple[str, str]] = set()
    with SYNC_LOG_PATH.open("r", encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            if row.get("status") in {"SUCCESS", "SKIPPED_NO_DIFF"}:
                rid = (row.get("record_id") or "").strip()
                ph = (row.get("payload_hash") or "").strip()
                if rid and ph:
                    done.add((rid, ph))
    return done


def _append_sync_log(
    record_id: str,
    payload_hash: str,
    status: str,
    error_msg: str = "",
) -> None:
    file_exists = SYNC_LOG_PATH.exists() and SYNC_LOG_PATH.stat().st_size > 0
    with SYNC_LOG_PATH.open("a", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        if not file_exists:
            writer.writerow(["record_id", "payload_hash", "status", "timestamp", "error_msg"])
        writer.writerow([record_id, payload_hash, status, _utc_now_iso(), error_msg])


def _load_records() -> list[dict[str, Any]]:
    if not DATA_PATH.exists():
        raise FileNotFoundError(
            f"No existe {DATA_PATH}. Ejecuta primero: python web_sync/02_extract_data.py"
        )
    with DATA_PATH.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, list):
        raise ValueError(f"{DATA_PATH} debe contener una lista JSON de registros.")
    return data


# =============================================================================
# HELPERS DE PLAYWRIGHT
# =============================================================================
def _resolve_locator(page: Page, spec: dict[str, Any]) -> Locator:
    by = spec.get("by")
    if by == "label":
        return page.get_by_label(spec["value"], exact=bool(spec.get("exact", False)))
    if by == "role":
        return page.get_by_role(spec["role"], name=spec.get("name"), exact=bool(spec.get("exact", False)))
    if by == "placeholder":
        return page.get_by_placeholder(spec["value"], exact=bool(spec.get("exact", False)))
    if by == "testid":
        return page.get_by_test_id(spec["value"])
    if by == "css":
        return page.locator(spec["value"])
    raise ValueError(f"Selector no configurado o inválido: {spec!r}")


def _to_bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    text = str(value).strip().lower()
    return text in {"true", "1", "yes", "si", "sí"}


def _read_current_ui_value(locator: Locator, field_type: str) -> str:
    if field_type == "checkbox":
        return "true" if locator.is_checked() else "false"
    return (locator.input_value() or "").strip()


def _normalize_target_value(value: Any, field_type: str) -> str:
    if value is None:
        return "false" if field_type == "checkbox" else ""
    if field_type == "checkbox":
        return "true" if _to_bool(value) else "false"
    return str(value).strip()


def _apply_field_value(locator: Locator, field_type: str, target_value: str) -> None:
    if field_type == "checkbox":
        locator.set_checked(_to_bool(target_value))
    elif field_type == "select":
        try:
            locator.select_option(label=target_value)
        except PlaywrightTimeoutError:
            locator.select_option(value=target_value)
    else:
        locator.fill(target_value)


def _open_participant_form(page: Page, record_id: str, payload: dict[str, Any]) -> None:
    """Abre la ficha VisitorReg directamente si hay registrationIdentifier, o vía /Registration/Team."""
    direct_id = str(payload.get(DIRECT_IDENTIFIER_KEY) or "").strip()
    if direct_id:
        url = VISITOR_REG_URL_TEMPLATE.format(registration_identifier=direct_id)
        page.goto(url, wait_until="domcontentloaded", timeout=ACTION_TIMEOUT_MS)
    else:
        page.goto(TEAM_SEARCH_URL, wait_until="domcontentloaded", timeout=ACTION_TIMEOUT_MS)
        if "/Account" in page.url:
            raise RuntimeError(
                "La sesión expiró y redirigió al login. "
                "Vuelve a ejecutar: python web_sync/01_save_session.py"
            )

        search_input = _resolve_locator(page, SELECTORS["search_input"])
        search_input.wait_for(state="visible", timeout=ACTION_TIMEOUT_MS)
        search_term = str(payload.get(SEARCH_NUMBER_KEY) or record_id).strip()
        search_input.fill(search_term)

        if SELECTORS.get("search_button"):
            _resolve_locator(page, SELECTORS["search_button"]).click()
        else:
            search_input.press("Enter")

        edit_btn = _resolve_locator(page, SELECTORS["edit_row_button"]).first
        edit_btn.wait_for(state="visible", timeout=ACTION_TIMEOUT_MS)
        edit_btn.click()
        page.wait_for_load_state("domcontentloaded", timeout=ACTION_TIMEOUT_MS)

    if "/Account" in page.url:
        raise RuntimeError(
            "La sesión expiró y redirigió al login. "
            "Vuelve a ejecutar: python web_sync/01_save_session.py"
        )

    if SELECTORS.get("form_ready_marker"):
        _resolve_locator(page, SELECTORS["form_ready_marker"]).wait_for(
            state="visible",
            timeout=ACTION_TIMEOUT_MS,
        )


def _sync_single_record(
    page: Page,
    record_id: str,
    payload: dict[str, Any],
    dry_run: bool,
) -> tuple[str, str]:
    """Procesa un registro en la UI. Retorna (status, detail)."""
    _open_participant_form(page, record_id, payload)

    changes_applied = 0
    for mapping in FIELD_MAPPINGS:
        key = mapping["payload_key"]
        field_type = mapping.get("type", "text")
        locator = _resolve_locator(page, mapping["selector"])
        locator.wait_for(state="visible", timeout=ACTION_TIMEOUT_MS)

        target_value = _normalize_target_value(payload.get(key), field_type)
        current_value = _read_current_ui_value(locator, field_type)

        if current_value == target_value:
            continue

        _apply_field_value(locator, field_type, target_value)
        changes_applied += 1

    if changes_applied == 0:
        return "SKIPPED_NO_DIFF", "Formulario ya refleja los valores esperados"

    if dry_run:
        return "DRY_RUN", f"{changes_applied} campo(s) completados sin guardar"

    save_btn = _resolve_locator(page, SELECTORS["save_button"])
    save_btn.wait_for(state="visible", timeout=ACTION_TIMEOUT_MS)
    save_btn.click()

    success_el = _resolve_locator(page, SELECTORS["success_indicator"])
    success_el.wait_for(state="visible", timeout=ACTION_TIMEOUT_MS)
    return "SUCCESS", f"{changes_applied} campo(s) actualizados"


def _check_configuration(records: list[dict[str, Any]]) -> list[str]:
    missing: list[str] = []
    has_direct_ids = bool(records) and all(
        str(r.get("payload", {}).get(DIRECT_IDENTIFIER_KEY) or "").strip()
        for r in records
    )

    if not has_direct_ids:
        if not SELECTORS.get("search_input"):
            missing.append("SELECTORS['search_input']")
        if not SELECTORS.get("edit_row_button"):
            missing.append("SELECTORS['edit_row_button']")

    if not SELECTORS.get("save_button"):
        missing.append("SELECTORS['save_button']")
    if not SELECTORS.get("success_indicator"):
        missing.append("SELECTORS['success_indicator']")
    if not FIELD_MAPPINGS:
        missing.append("FIELD_MAPPINGS")
    return missing


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Sincroniza registros de data_to_sync.json hacia Accredit Solutions (WSJ 2027)."
    )
    parser.add_argument(
        "--headed",
        action="store_true",
        help="Ejecuta Chromium en modo visible (por defecto headless).",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Procesa como máximo N registros pendientes en esta corrida.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Completa el formulario sin ejecutar el guardado final.",
    )
    parser.add_argument(
        "--yes",
        action="store_true",
        help="Omite la confirmación interactiva previa a ejecutar cambios en la web.",
    )
    return parser.parse_args()


def main() -> int:
    args = _parse_args()
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)

    if not AUTH_STATE_PATH.exists():
        print(
            f"[ERROR] No se encontró {AUTH_STATE_PATH}.\n"
            "Ejecuta primero: python web_sync/01_save_session.py",
            file=sys.stderr,
        )
        return 1

    records = _load_records()
    missing_cfg = _check_configuration(records)
    if missing_cfg:
        print(
            "[PENDIENTE] Faltan selectores/mapeos por confirmar en web_sync/03_sync_web.py:\n"
            + "\n".join(f"  - {item}" for item in missing_cfg)
            + "\n\nCaptúralos con:\n"
            f"  playwright codegen --load-storage={AUTH_STATE_PATH} {TEAM_SEARCH_URL}",
            file=sys.stderr,
        )
        return 1

    last_hashes = _load_json_dict(LAST_HASHES_PATH)
    done_pairs = _load_successful_sync_pairs()

    pending: list[dict[str, Any]] = []
    skipped_already_synced = 0
    for item in records:
        rid = str(item.get("record_id") or "").strip()
        ph = str(item.get("payload_hash") or "").strip()
        if not rid or not ph:
            continue
        if last_hashes.get(rid) == ph or (rid, ph) in done_pairs:
            skipped_already_synced += 1
            continue
        pending.append(item)

    if args.limit is not None:
        pending = pending[: max(0, args.limit)]

    print("=== Plan de Sincronización (03_sync_web.py) ===")
    print(f"Total en data_to_sync.json:    {len(records)}")
    print(f"Omitidos (ya sincronizados):   {skipped_already_synced}")
    print(f"A procesar en esta corrida:    {len(pending)}")
    print(f"Modo:                          {'DRY-RUN (sin guardar)' if args.dry_run else 'ESCRITURA REAL'}")
    print(f"Navegador:                     {'visible (--headed)' if args.headed else 'headless'}")

    if not pending:
        print("No hay registros pendientes por sincronizar.")
        return 0

    if not args.dry_run and not args.yes:
        confirm = input(
            f"\n¿Confirmas aplicar cambios en el sitio web para estos {len(pending)} registros? [s/N]: "
        ).strip().lower()
        if confirm not in {"s", "si", "sí", "y", "yes"}:
            print("Ejecución cancelada por el usuario.")
            return 0

    counts = {"SUCCESS": 0, "SKIPPED_NO_DIFF": 0, "DRY_RUN": 0, "FAILED": 0}

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=not args.headed)
        context = browser.new_context(storage_state=str(AUTH_STATE_PATH))
        page = context.new_page()
        page.set_default_timeout(ACTION_TIMEOUT_MS)

        try:
            for idx, item in enumerate(pending, start=1):
                rid = str(item["record_id"]).strip()
                ph = str(item["payload_hash"]).strip()
                payload = item.get("payload") or {}

                print(f"[{idx}/{len(pending)}] Procesando {rid}...")
                try:
                    status, detail = _sync_single_record(page, rid, payload, args.dry_run)
                    counts[status] = counts.get(status, 0) + 1

                    if status in {"SUCCESS", "SKIPPED_NO_DIFF"}:
                        last_hashes[rid] = ph
                        _save_last_hashes(last_hashes)
                        _append_sync_log(rid, ph, status, "" if status == "SUCCESS" else detail)
                    elif status == "DRY_RUN":
                        print(f"  -> [DRY-RUN] {detail}")
                    print(f"  -> {status}: {detail}")
                except Exception as exc:
                    counts["FAILED"] += 1
                    err_msg = f"{type(exc).__name__}: {exc}".replace("\n", " ").strip()
                    screenshot_path = SCREENSHOTS_DIR / f"error_{_safe_filename(rid)}.png"
                    try:
                        page.screenshot(path=str(screenshot_path), full_page=True)
                    except Exception:
                        pass
                    _append_sync_log(rid, ph, "FAILED", err_msg)
                    print(f"  -> FAILED: {err_msg} (captura: {screenshot_path})", file=sys.stderr)

                if idx < len(pending):
                    time.sleep(DELAY_BETWEEN_RECORDS_SEC)
        finally:
            browser.close()

    print("\n=== Resumen Final (03_sync_web.py) ===")
    for key, val in counts.items():
        if val or key in {"SUCCESS", "SKIPPED_NO_DIFF", "FAILED"}:
            print(f"{key:18s}: {val}")
    print(f"Log persistente:   {SYNC_LOG_PATH}")
    return 0 if counts["FAILED"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
