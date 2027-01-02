"""Fase 4: Sincroniza data_to_sync.json en Accredit Solutions (WSJ 2027) vía Playwright.

Interfaces principales del portal:
  - Login:                https://wsj2027.accredit-solutions.com/Registration/Account#
  - Buscador (Team):      https://wsj2027.accredit-solutions.com/Registration/Team
  - Ficha (VisitorReg):   https://wsj2027.accredit-solutions.com/Registration/Home/VisitorReg?registrationIdentifier=<ID>&IsFromPrevReg=1

Wizard de 5 pestañas en VisitorReg (0..4):
  - Tab 0: Datos personales / GDPR / Dirección / Patrol ID
  - Tab 1: Autoridad parental / Apoderado legal
  - Tab 2: Email, Pasaporte y Viaje (llegada/salida)
  - Tab 3: Contacto de emergencia, Salud, Adaptaciones y Adult Carer (AC)
  - Tab 4: Preguntas de comodidad y botón final " Finish"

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
# URLS Y PARÁMETROS DEL PORTAL DESTINO
# =============================================================================
LOGIN_URL = "https://wsj2027.accredit-solutions.com/Registration/Account#"
TEAM_SEARCH_URL = "https://wsj2027.accredit-solutions.com/Registration/Team?tenantIdentifier=_vkn3-9B5EOKrDGsHJL5pQ"
VISITOR_REG_URL_TEMPLATE = (
    "https://wsj2027.accredit-solutions.com/Registration/Home/VisitorReg"
    "?registrationIdentifier={registration_identifier}&IsFromPrevReg=1"
)

TOTAL_WIZARD_TABS = 5  # Tabs 0..4
DELAY_BETWEEN_RECORDS_SEC = 1.5
ACTION_TIMEOUT_MS = 15_000
REQUIRED_AUTH_COOKIE = ".Accredit"
ASPNET_ERROR_MARKERS = (
    "server error in '/'",
    "object reference not set",
    "nullreferenceexception",
)

# =============================================================================
# SELECTORES VERIFICADOS CON `playwright codegen`
# =============================================================================
SELECTORS: dict[str, dict[str, Any]] = {
    # Buscador de participantes (/Registration/Team)
    "search_input": {"by": "role", "role": "spinbutton", "name": "Registration Number"},
    "search_button": {"by": "role", "role": "button", "name": "Search"},
    "edit_row_button": {"by": "role", "role": "link", "name": "View/Edit"},

    # Ficha del participante (/Registration/Home/VisitorReg)
    "form_ready_marker": {"by": "testid", "value": "visitorreg-patrol id-textbox"},
    "next_button": {"by": "role", "role": "button", "name": "Next "},
    "save_button": {"by": "role", "role": "button", "name": " Finish"},
    # Opcional: si conoces un toast/mensaje específico tras " Finish", agrégalo aquí.
    # Si queda vacío, se verifica que la URL salga de /VisitorReg tras guardar.
    "success_indicator": {},
}

# Clave de búsqueda numérica en /Registration/Team (spinbutton "Registration Number")
SEARCH_NUMBER_KEY = "Registration Number"

# Clave opcional dentro de `payload` si el registro ya trae `registrationIdentifier`
# para navegar directo a VISITOR_REG_URL_TEMPLATE sin pasar por el buscador.
DIRECT_IDENTIFIER_KEY = "registrationIdentifier"

# =============================================================================
# MAPEO DE CAMPOS POR PESTAÑA (payload_key de wsj_poland_bulk_export.sql -> UI)
# =============================================================================
# Solo se tocan los campos cuya `payload_key` esté presente en el `payload` del
# registro (así puedes controlar qué se actualiza usando FIELDS_TO_SYNC en 02_extract_data.py).
# Nota: Los dropdowns Select2 dinámicos (país, fechas, idiomas, confort) no se incluyen
# aquí todavía para evitar errores con IDs autogenerados.
FIELD_MAPPINGS: list[dict[str, Any]] = [
    # --- Tab 0: Datos personales / GDPR / Dirección / Patrol ID ---
    {"tab": 0, "payload_key": "Please agree to the GDPR agreement", "type": "checkbox", "selector": {"by": "role", "role": "checkbox", "name": "Please agree to the GDPR"}},
    {"tab": 0, "payload_key": "Patrol ID", "type": "text", "selector": {"by": "testid", "value": "visitorreg-patrol id-textbox"}},
    {"tab": 0, "payload_key": "First Name", "type": "text", "selector": {"by": "testid", "value": "visitorreg-txtforename-textbox"}},
    {"tab": 0, "payload_key": "Last Name", "type": "text", "selector": {"by": "testid", "value": "visitorreg-txtsurname-textbox"}},
    {"tab": 0, "payload_key": "Surname at birth (former family name(s))", "type": "text", "selector": {"by": "testid", "value": "visitorreg-surname at birth (former family name(s))-textbox"}},
    {"tab": 0, "payload_key": "Known as name", "type": "text", "selector": {"by": "testid", "value": "visitorreg-txtnameonpass-textbox"}},
    {"tab": 0, "payload_key": "Religion(s)", "type": "text", "selector": {"by": "testid", "value": "visitorreg-religion(s)-textbox"}},
    {"tab": 0, "payload_key": "National Identity Number", "type": "text", "selector": {"by": "testid", "value": "visitorreg-please state your national identity number (if applicable)-textbox"}},
    {"tab": 0, "payload_key": "Address 1", "type": "text", "selector": {"by": "testid", "value": "visitorreg-txtaddress1-textbox"}},
    {"tab": 0, "payload_key": "Address 2", "type": "text", "selector": {"by": "testid", "value": "visitorreg-txtaddress2-textbox"}},
    {"tab": 0, "payload_key": "City", "type": "text", "selector": {"by": "testid", "value": "visitorreg-txtcity-textbox"}},
    {"tab": 0, "payload_key": "State County", "type": "text", "selector": {"by": "testid", "value": "visitorreg-txtstatecounty-textbox"}},
    {"tab": 0, "payload_key": "Postcode", "type": "text", "selector": {"by": "testid", "value": "visitorreg-txtpostcode-textbox"}},
    {"tab": 0, "payload_key": "What is your native language?", "type": "text", "selector": {"by": "testid", "value": "visitorreg-what is your native language?-textbox"}},

    # --- Tab 1: Autoridad parental / Apoderado legal ---
    {"tab": 1, "payload_key": "Guardian - Given name", "type": "text", "selector": {"by": "testid", "value": "visitorreg-parental authority / legal guardian - given name-textbox"}},
    {"tab": 1, "payload_key": "Guardian - Surname", "type": "text", "selector": {"by": "testid", "value": "visitorreg-parental authority / legal guardian -  surname (as in legal document)-textbox"}},
    {"tab": 1, "payload_key": "Guardian - Nationality", "type": "text", "selector": {"by": "testid", "value": "visitorreg-parental authority / legal guardian -nationality-textbox"}},
    {"tab": 1, "payload_key": "Guardian - Email address", "type": "text", "selector": {"by": "testid", "value": "visitorreg-parental authority / legal guardian - email address-textbox"}},
    {"tab": 1, "payload_key": "Guardian - Phone number", "type": "text", "selector": {"by": "testid", "value": "visitorreg-parental authority / legal guardian - phone number-textbox"}},
    {"tab": 1, "payload_key": "Guardian - Language", "type": "text", "selector": {"by": "testid", "value": "visitorreg-parental authority / legal guardian - language-textbox"}},
    {"tab": 1, "payload_key": "Guardian - Home address 1", "type": "text", "selector": {"by": "testid", "value": "visitorreg-parental authority / legal guardian - home address 1-textbox"}},
    {"tab": 1, "payload_key": "Guardian - Home address 2", "type": "text", "selector": {"by": "testid", "value": "visitorreg-parental authority / legal guardian - home address 2-textbox"}},
    {"tab": 1, "payload_key": "Guardian - City", "type": "text", "selector": {"by": "testid", "value": "visitorreg-parental authority / legal guardian - city-textbox"}},
    {"tab": 1, "payload_key": "Guardian - State", "type": "text", "selector": {"by": "testid", "value": "visitorreg-parental authority / legal guardian - state-textbox"}},
    {"tab": 1, "payload_key": "Guardian - Postcode", "type": "text", "selector": {"by": "testid", "value": "visitorreg-parental authority / legal guardian - postcode-textbox"}},
    {"tab": 1, "payload_key": "Guardian - Country", "type": "text", "selector": {"by": "testid", "value": "visitorreg-parental authority / legal guardian - country-textbox"}},

    # --- Tab 2: Email, Pasaporte y Viaje ---
    {"tab": 2, "payload_key": "Email Address / Adresse e-mail", "type": "text", "selector": {"by": "testid", "value": "visitorreg-txtemailaddress-textbox"}},
    {"tab": 2, "payload_key": "Travel Document Number", "type": "text", "selector": {"by": "testid", "value": "visitorreg-travel document number-textbox"}},
    {"tab": 2, "payload_key": "Arrival time", "type": "text", "selector": {"by": "testid", "value": "visitorreg-arrival time-textbox"}},
    {"tab": 2, "payload_key": "Arrival Number", "type": "text", "selector": {"by": "testid", "value": "visitorreg-arrival number-textbox"}},
    {"tab": 2, "payload_key": "Departure Time", "type": "text", "selector": {"by": "testid", "value": "visitorreg-departure time-textbox"}},
    {"tab": 2, "payload_key": "Departure Number", "type": "text", "selector": {"by": "testid", "value": "visitorreg-departure number-textbox"}},

    # --- Tab 3: Contacto de emergencia, Salud, Adaptaciones y AC ---
    {"tab": 3, "payload_key": "Emergency Contact - First Name", "type": "text", "selector": {"by": "testid", "value": "visitorreg-emergency contact - first (given) name-textbox"}},
    {"tab": 3, "payload_key": "Emergency Contact - Surname", "type": "text", "selector": {"by": "testid", "value": "visitorreg-emergency contact - surname-textbox"}},
    {"tab": 3, "payload_key": "Emergency Contact - Nationality", "type": "text", "selector": {"by": "testid", "value": "visitorreg-emergency contact - nationality-textbox"}},
    {"tab": 3, "payload_key": "Emergency Contact Email Address", "type": "text", "selector": {"by": "testid", "value": "visitorreg-emergency contact email address-textbox"}},
    {"tab": 3, "payload_key": "Emergency Contact - Phone Number", "type": "text", "selector": {"by": "testid", "value": "visitorreg-emergency contact - phone number-textbox"}},
    {"tab": 3, "payload_key": "Emergency Contact - Address 1", "type": "text", "selector": {"by": "testid", "value": "visitorreg-emergency contact - address 1-textbox"}},
    {"tab": 3, "payload_key": "Emergency Contact - Address 2", "type": "text", "selector": {"by": "testid", "value": "visitorreg-emergency contact - address 2-textbox"}},
    {"tab": 3, "payload_key": "Emergency Contact - City", "type": "text", "selector": {"by": "testid", "value": "visitorreg-emergency contact - city-textbox"}},
    {"tab": 3, "payload_key": "Emergency Contact - State", "type": "text", "selector": {"by": "testid", "value": "visitorreg-emergency contact - state-textbox"}},
    {"tab": 3, "payload_key": "Emergency Contact - Postcode", "type": "text", "selector": {"by": "testid", "value": "visitorreg-emergency contact - postcode-textbox"}},
    {"tab": 3, "payload_key": "Emergency Contact - Country", "type": "text", "selector": {"by": "testid", "value": "visitorreg-emergency contact - country-textbox"}},
    {"tab": 3, "payload_key": "Regular medicines & dosage", "type": "text", "selector": {"by": "testid", "value": "visitorreg-please specify all medicines you consume regularly, along with dosage (trade names of medications along with chemical names)-textarea"}},
    {"tab": 3, "payload_key": "Religious beliefs influencing health?", "type": "text", "selector": {"by": "testid", "value": "visitorreg-do you have any religious or clerical beliefs that influence health decisions?-textarea"}},
    {"tab": 3, "payload_key": "What is your blood type?", "type": "text", "selector": {"by": "testid", "value": "visitorreg-what is your blood type?-textbox"}},
    {"tab": 3, "payload_key": "Other significant visual impairment?", "type": "text", "selector": {"by": "testid", "value": "visitorreg-do you have any other significant visual impairment?-textarea"}},
    {"tab": 3, "payload_key": "Struggle with noises/lights/crowds?", "type": "text", "selector": {"by": "testid", "value": "visitorreg-do you struggle with any of the following: loud noises, bright lights, crowds?-textarea"}},
    {"tab": 3, "payload_key": "Specify disability & adaptations needed", "type": "text", "selector": {"by": "testid", "value": "visitorreg-please specify the condition/disability and the medication/adaptations needed-textarea"}},
    {"tab": 3, "payload_key": "AC - First name(s)", "type": "text", "selector": {"by": "testid", "value": "visitorreg-ac - first name(s)  (given name(s)) as in the travel document-textbox"}},
    {"tab": 3, "payload_key": "AC - Surname", "type": "text", "selector": {"by": "testid", "value": "visitorreg-ac - surname (family name) - as in the travel document-textbox"}},
    {"tab": 3, "payload_key": "AC - Email address", "type": "text", "selector": {"by": "testid", "value": "visitorreg-ac - email address-textbox"}},
]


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


def _has_required_auth_cookie(auth_state_path: Path) -> tuple[bool, list[str]]:
    """Verifica que auth_state.json incluya la cookie .Accredit sin exponer valores."""
    if not auth_state_path.exists():
        return False, []
    with auth_state_path.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    cookies = data.get("cookies", []) if isinstance(data, dict) else []
    names = sorted({str(c.get("name")) for c in cookies if isinstance(c, dict) and c.get("name")})
    return REQUIRED_AUTH_COOKIE in names, names


def _assert_no_aspnet_error(page: Page) -> None:
    """Detecta páginas de error ASP.NET (YSOD) por título o cuerpo."""
    title_lower = (page.title() or "").lower()
    body_lower = ""
    try:
        body_lower = (page.locator("body").inner_text(timeout=2_000) or "").lower()
    except Exception:
        pass
    combined = f"{title_lower}\n{body_lower}"
    if any(marker in combined for marker in ASPNET_ERROR_MARKERS):
        raise RuntimeError(
            f"El servidor de Accredit Solutions devolvió Server Error en: {page.url}"
        )


def _open_participant_form(
    page: Page,
    record_id: str,
    payload: dict[str, Any],
    team_url: str = TEAM_SEARCH_URL,
) -> None:
    """Abre la ficha VisitorReg directamente si hay registrationIdentifier, o vía /Registration/Team."""
    direct_id = str(payload.get(DIRECT_IDENTIFIER_KEY) or "").strip()
    if direct_id:
        url = VISITOR_REG_URL_TEMPLATE.format(registration_identifier=direct_id)
        page.goto(url, wait_until="domcontentloaded", timeout=ACTION_TIMEOUT_MS)
    else:
        already_on_team = "/registration/team" in page.url.lower()
        if not already_on_team:
            print(f"[DEBUG] Navegando al buscador: {team_url} (desde {page.url})")
            page.goto(team_url, wait_until="domcontentloaded", referer=LOGIN_URL, timeout=ACTION_TIMEOUT_MS)
        if "/account" in page.url.lower():
            raise RuntimeError(
                "La sesión expiró y redirigió al login. "
                "Vuelve a ejecutar: python web_sync/01_save_session.py"
            )
        _assert_no_aspnet_error(page)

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
    _assert_no_aspnet_error(page)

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
    team_url: str = TEAM_SEARCH_URL,
) -> tuple[str, str]:
    """Recorre el wizard de 5 pestañas en VisitorReg y aplica los cambios. Retorna (status, detail)."""
    _open_participant_form(page, record_id, payload, team_url=team_url)

    mappings_by_tab: dict[int, list[dict[str, Any]]] = {}
    for mapping in FIELD_MAPPINGS:
        if mapping["payload_key"] in payload:
            tab_idx = int(mapping.get("tab", 0))
            mappings_by_tab.setdefault(tab_idx, []).append(mapping)

    if not mappings_by_tab:
        return "SKIPPED_NO_DIFF", "Ninguno de los campos mapeados está presente en el payload"

    max_tab_to_visit = max(mappings_by_tab.keys())
    next_btn_spec = SELECTORS["next_button"]
    changes_applied = 0
    changed_fields: list[str] = []

    for tab_idx in range(TOTAL_WIZARD_TABS):
        tab_fields = mappings_by_tab.get(tab_idx, [])
        for mapping in tab_fields:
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
            changed_fields.append(key)

        # Si ya revisamos la última pestaña con campos y no hubo diferencias, evitamos avanzar/guardar
        if tab_idx >= max_tab_to_visit and changes_applied == 0:
            return "SKIPPED_NO_DIFF", "Formulario ya refleja los valores esperados"

        # En dry-run no hace falta seguir avanzando si ya completamos la última pestaña con campos
        if dry_run and tab_idx >= max_tab_to_visit:
            detail = f"{changes_applied} campo(s) completados sin guardar ({', '.join(changed_fields[:5])})"
            return "DRY_RUN", detail

        # Avanzar a la siguiente pestaña del wizard (0 -> 1 -> 2 -> 3 -> 4)
        if tab_idx < TOTAL_WIZARD_TABS - 1:
            next_btn = _resolve_locator(page, next_btn_spec)
            next_btn.wait_for(state="visible", timeout=ACTION_TIMEOUT_MS)
            next_btn.click()

    if changes_applied == 0:
        return "SKIPPED_NO_DIFF", "Formulario ya refleja los valores esperados"

    if dry_run:
        return "DRY_RUN", f"{changes_applied} campo(s) completados sin guardar"

    save_btn = _resolve_locator(page, SELECTORS["save_button"])
    save_btn.wait_for(state="visible", timeout=ACTION_TIMEOUT_MS)
    save_btn.click()

    if SELECTORS.get("success_indicator"):
        success_el = _resolve_locator(page, SELECTORS["success_indicator"])
        success_el.wait_for(state="visible", timeout=ACTION_TIMEOUT_MS)
    else:
        # Señal de éxito por defecto: esperar que el wizard salga de VisitorReg tras " Finish"
        page.wait_for_url(lambda url: "/VisitorReg" not in url, timeout=ACTION_TIMEOUT_MS)

    return "SUCCESS", f"{changes_applied} campo(s) actualizados ({', '.join(changed_fields[:5])})"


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

    if not SELECTORS.get("next_button"):
        missing.append("SELECTORS['next_button']")
    if not SELECTORS.get("save_button"):
        missing.append("SELECTORS['save_button']")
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
    parser.add_argument(
        "--interactive-login",
        action="store_true",
        help="Abre Chromium visible para iniciar sesión en vivo (conserva sessionStorage y evita errores de sesión ASP.NET).",
    )
    parser.add_argument(
        "--cdp-url",
        type=str,
        default=None,
        help="Conecta a un Chrome real ya abierto con depuración remota (ej: http://127.0.0.1:9222).",
    )
    return parser.parse_args()


def main() -> int:
    args = _parse_args()
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)

    if not args.interactive_login and not args.cdp_url:
        if not AUTH_STATE_PATH.exists():
            print(
                f"[ERROR] No se encontró {AUTH_STATE_PATH}.\n"
                "Ejecuta primero: python web_sync/01_save_session.py (o usa --interactive-login / --cdp-url).",
                file=sys.stderr,
            )
            return 1
        has_auth_cookie, cookie_names = _has_required_auth_cookie(AUTH_STATE_PATH)
        if not has_auth_cookie:
            print(
                f"[ERROR] Falta la cookie de autenticación '{REQUIRED_AUTH_COOKIE}' en {AUTH_STATE_PATH}.\n"
                f"Cookies encontradas (solo nombres): {cookie_names}\n"
                "Importa tus cookies desde Chrome con:\n"
                "  python web_sync/01_save_session.py --import-cookies",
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

    if args.cdp_url:
        browser_mode = "Chrome real (--cdp-url)"
    elif args.interactive_login:
        browser_mode = "visible (--interactive-login)"
    elif args.headed:
        browser_mode = "visible (--headed)"
    else:
        browser_mode = "headless"

    print("=== Plan de Sincronización (03_sync_web.py) ===")
    print(f"Total en data_to_sync.json:    {len(records)}")
    print(f"Omitidos (ya sincronizados):   {skipped_already_synced}")
    print(f"A procesar en esta corrida:    {len(pending)}")
    print(f"Modo:                          {'DRY-RUN (sin guardar)' if args.dry_run else 'ESCRITURA REAL'}")
    print(f"Navegador:                     {browser_mode}")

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
        use_headed = args.headed or args.interactive_login
        active_team_url = TEAM_SEARCH_URL
        owns_browser = not bool(args.cdp_url)

        if args.cdp_url:
            print(f"[INFO] Conectando a Chrome real vía CDP: {args.cdp_url}")
            browser = p.chromium.connect_over_cdp(args.cdp_url)
            all_pages = [pg for ctx in browser.contexts for pg in ctx.pages]
            if not all_pages:
                context = browser.contexts[0] if browser.contexts else browser.new_context()
                page = context.new_page()
            else:
                page = all_pages[-1]
                for pg in reversed(all_pages):
                    if "/registration/team" in pg.url.lower():
                        page = pg
                        active_team_url = page.url
                        break
            page.set_default_timeout(ACTION_TIMEOUT_MS)
            print(f"[INFO] Pestañas detectadas: {[pg.url for pg in all_pages]}")
            print(f"[INFO] Usando pestaña: {page.url}")
        else:
            browser = p.chromium.launch(headless=not use_headed)
            if args.interactive_login:
                context = browser.new_context()
                page = context.new_page()
                page.set_default_timeout(ACTION_TIMEOUT_MS)
                page.goto(LOGIN_URL, wait_until="domcontentloaded")
                print("\nInicia sesión en Chromium y navega hasta ver el buscador de participantes:")
                print(f"  {TEAM_SEARCH_URL}")
                input(">>> Cuando ya veas la lista/buscador sin errores, presiona ENTER para continuar... ")
                print("[DEBUG] Pestañas abiertas:", [pg.url for pg in context.pages])
                for pg in reversed(context.pages):
                    if "/registration/team" in pg.url.lower():
                        page = pg
                        page.set_default_timeout(ACTION_TIMEOUT_MS)
                        active_team_url = page.url
                        print(f"[INFO] Reutilizando pestaña activa del buscador: {active_team_url}")
                        break
                else:
                    print(f"[DEBUG] URL activa al presionar ENTER: {page.url}")
                live_cookie_names = sorted(
                    {str(c.get("name")) for c in context.cookies() if c.get("name")}
                )
                if REQUIRED_AUTH_COOKIE in live_cookie_names:
                    context.storage_state(path=str(AUTH_STATE_PATH))
                else:
                    print(
                        f"[AVISO] No se encontró '{REQUIRED_AUTH_COOKIE}'; "
                        "no se sobrescribió auth_state.json."
                    )
            else:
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
                    status, detail = _sync_single_record(
                        page, rid, payload, args.dry_run, team_url=active_team_url
                    )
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
            if owns_browser:
                browser.close()

    print("\n=== Resumen Final (03_sync_web.py) ===")
    for key, val in counts.items():
        if val or key in {"SUCCESS", "SKIPPED_NO_DIFF", "FAILED"}:
            print(f"{key:18s}: {val}")
    print(f"Log persistente:   {SYNC_LOG_PATH}")
    return 0 if counts["FAILED"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
