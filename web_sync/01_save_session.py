"""Fase 1: Inicia sesión manualmente en el portal destino y guarda el estado de autenticación.

Uso:
    python web_sync/01_save_session.py
    python web_sync/01_save_session.py --import-cookies
    python web_sync/01_save_session.py --import-cookies --skip-verify

Variables de entorno opcionales (en web_sync/.env o .env de la raíz):
    WEB_SYNC_LOGIN_URL   URL de inicio de sesión del portal destino.
    WEB_SYNC_TARGET_URL  URL del formulario/listado (para sugerir comando codegen).
"""

from __future__ import annotations

import argparse
import getpass
import json
import os
import sys
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from playwright.sync_api import sync_playwright

BASE_DIR = Path(__file__).resolve().parent
REPO_ROOT = BASE_DIR.parent
AUTH_STATE_PATH = BASE_DIR / "auth_state.json"

# Cargar primero web_sync/.env (si existe) y luego .env del proyecto raíz
load_dotenv(BASE_DIR / ".env")
load_dotenv(REPO_ROOT / ".env")

# URL del portal WSJ 2027 Accredit Solutions (puede sobreescribirse vía .env)
DEFAULT_LOGIN_URL = "https://wsj2027.accredit-solutions.com/Registration/Account#"
DEFAULT_TARGET_URL = "https://wsj2027.accredit-solutions.com/Registration/Team?tenantIdentifier=_vkn3-9B5EOKrDGsHJL5pQ"

PORTAL_DOMAIN = "wsj2027.accredit-solutions.com"
REQUIRED_AUTH_COOKIE = ".Accredit"
SESSION_STATE_COOKIE = ".Accredit-WORLDSCOUTJAMBOREE-live-SS"
ASPNET_ERROR_MARKERS = (
    "server error in '/'",
    "object reference not set",
    "nullreferenceexception",
)


def _clean_cookie_value(raw: str) -> str:
    value = raw.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in {'"', "'"}:
        value = value[1:-1].strip()
    return value


def _load_auth_state(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {"cookies": [], "origins": []}
    with path.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict):
        return {"cookies": [], "origins": []}
    cookies = data.get("cookies")
    origins = data.get("origins")
    return {
        "cookies": list(cookies) if isinstance(cookies, list) else [],
        "origins": list(origins) if isinstance(origins, list) else [],
    }


def _save_auth_state_atomic(path: Path, state: dict[str, Any]) -> None:
    tmp_path = path.with_suffix(".json.tmp")
    with tmp_path.open("w", encoding="utf-8") as fh:
        json.dump(state, fh, ensure_ascii=False, indent=2)
    tmp_path.replace(path)


def _upsert_cookie(
    cookies: list[dict[str, Any]],
    name: str,
    value: str,
    *,
    http_only: bool,
) -> None:
    cleaned_value = _clean_cookie_value(value)
    new_cookie: dict[str, Any] = {
        "name": name,
        "value": cleaned_value,
        "domain": PORTAL_DOMAIN,
        "path": "/",
        "expires": -1,
        "httpOnly": http_only,
        "secure": True,
        "sameSite": "Lax",
    }
    for idx, existing in enumerate(cookies):
        if existing.get("name") == name and existing.get("domain") == PORTAL_DOMAIN:
            cookies[idx] = new_cookie
            return
    cookies.append(new_cookie)


def _verify_saved_session(target_url: str) -> bool:
    print(f"\nVerificando sesión guardada en: {target_url}")
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            try:
                context = browser.new_context(storage_state=str(AUTH_STATE_PATH))
                page = context.new_page()
                page.goto(target_url, wait_until="domcontentloaded", timeout=15_000)

                current_url = page.url
                if "/account" in current_url.lower():
                    print(
                        f"[ERROR] La sesión redirigió al login ({current_url}). "
                        "Verifica que la cookie .Accredit esté vigente.",
                        file=sys.stderr,
                    )
                    return False

                title_lower = (page.title() or "").lower()
                body_lower = ""
                try:
                    body_lower = (page.locator("body").inner_text(timeout=2_000) or "").lower()
                except Exception:
                    pass
                combined = f"{title_lower}\n{body_lower}"
                if any(marker in combined for marker in ASPNET_ERROR_MARKERS):
                    print(
                        f"[ERROR] El servidor devolvió un error ASP.NET en {current_url}. "
                        "Verifica también .Accredit-WORLDSCOUTJAMBOREE-live-SS, culture y filtered-tenants.",
                        file=sys.stderr,
                    )
                    return False

                page.get_by_role("spinbutton", name="Registration Number").wait_for(
                    state="visible",
                    timeout=10_000,
                )
                print(f"[OK] Sesión verificada correctamente en: {current_url}")
                return True
            finally:
                browser.close()
    except Exception as exc:
        print(
            f"[ERROR] No se pudo verificar la sesión: {type(exc).__name__}: {exc}",
            file=sys.stderr,
        )
        return False


def _run_import_cookies(target_url: str, skip_verify: bool) -> int:
    state = _load_auth_state(AUTH_STATE_PATH)
    cookies: list[dict[str, Any]] = state["cookies"]

    print("=== Importación local de cookies a web_sync/auth_state.json ===")
    print("En tu Chrome normal (donde el portal sí carga bien):")
    print("  1. Presiona F12 -> Application (Aplicación) -> Cookies -> https://" + PORTAL_DOMAIN)
    print("  2. Copia el valor (Value) de cada cookie solicitada.")
    print("  Nota: al pegar valores secretos, la entrada está oculta (no se verá nada en pantalla).\n")

    accredit_val = _clean_cookie_value(getpass.getpass(f"Valor de {REQUIRED_AUTH_COOKIE} (obligatorio): "))
    if not accredit_val:
        print(
            f"[ERROR] El valor de {REQUIRED_AUTH_COOKIE} está vacío. No se modificó {AUTH_STATE_PATH}.",
            file=sys.stderr,
        )
        return 1

    ss_val = _clean_cookie_value(
        getpass.getpass(f"Valor de {SESSION_STATE_COOKIE} (ENTER para conservar el existente): ")
    )

    _upsert_cookie(cookies, REQUIRED_AUTH_COOKIE, accredit_val, http_only=True)
    if ss_val:
        _upsert_cookie(cookies, SESSION_STATE_COOKIE, ss_val, http_only=True)

    existing_names = {
        c.get("name")
        for c in cookies
        if c.get("domain") == PORTAL_DOMAIN and c.get("name")
    }
    for optional_name in ("culture", "filtered-tenants"):
        if optional_name not in existing_names:
            opt_val = _clean_cookie_value(
                input(f"Valor de {optional_name} (opcional, ENTER para omitir): ")
            )
            if opt_val:
                _upsert_cookie(cookies, optional_name, opt_val, http_only=False)

    _save_auth_state_atomic(AUTH_STATE_PATH, state)

    saved_names = sorted(
        {str(c.get("name")) for c in cookies if c.get("name")}
    )
    print(f"\n[OK] auth_state.json actualizado en: {AUTH_STATE_PATH}")
    print(f"Cookies guardadas (solo nombres): {saved_names}")

    if skip_verify:
        print("Verificación omitida (--skip-verify).")
        return 0

    return 0 if _verify_saved_session(target_url) else 1


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Guarda o importa la sesión autenticada para web_sync/auth_state.json."
    )
    parser.add_argument(
        "--import-cookies",
        action="store_true",
        help="Importa de forma oculta las cookies desde Chrome DevTools a auth_state.json.",
    )
    parser.add_argument(
        "--skip-verify",
        action="store_true",
        help="Omite la verificación headless en /Registration/Team tras importar cookies.",
    )
    return parser.parse_args()


def main() -> int:
    args = _parse_args()
    login_url = (os.getenv("WEB_SYNC_LOGIN_URL") or DEFAULT_LOGIN_URL).strip()
    target_url = (os.getenv("WEB_SYNC_TARGET_URL") or DEFAULT_TARGET_URL or login_url).strip()

    if args.import_cookies:
        return _run_import_cookies(target_url=target_url, skip_verify=args.skip_verify)

    if not login_url:
        print(
            "[ERROR] Falta configurar la URL de login.\n"
            "Define WEB_SYNC_LOGIN_URL en web_sync/.env (o en la raíz .env), "
            "o completa DEFAULT_LOGIN_URL en web_sync/01_save_session.py.",
            file=sys.stderr,
        )
        return 1

    print(f"Abriendo Chromium visible en: {login_url}")
    print("Inicia sesión manualmente (incluyendo 2FA / CAPTCHA si aplica).")

    saved = False
    current_url = ""
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=False)
        context = browser.new_context()
        page = context.new_page()
        page.goto(login_url, wait_until="domcontentloaded")

        while True:
            resp = input(
                "\n>>> Cuando hayas completado el inicio de sesión, presiona ENTER para guardar auth_state.json "
                "(o escribe 'salir' para cancelar): "
            ).strip().lower()
            if resp in {"salir", "exit", "q"}:
                print(f"\nOperación cancelada. No se modificó {AUTH_STATE_PATH}.")
                break

            cookie_names = sorted({str(c.get("name")) for c in context.cookies() if c.get("name")})
            if REQUIRED_AUTH_COOKIE not in cookie_names:
                print(
                    f"\n[AVISO] Aún no se detecta la cookie '{REQUIRED_AUTH_COOKIE}'.\n"
                    f"Cookies detectadas (solo nombres): {cookie_names}\n"
                    "Completa el inicio de sesión y vuelve a presionar ENTER "
                    "(o escribe 'salir' para cancelar sin sobrescribir auth_state.json)."
                )
                continue

            context.storage_state(path=str(AUTH_STATE_PATH))
            saved = True
            current_url = page.url
            print(f"\n[OK] Sesión guardada en: {AUTH_STATE_PATH}")
            print(f"Cookies guardadas (solo nombres): {cookie_names}")
            print(f"URL actual al guardar: {current_url}")
            break

        browser.close()

    if not saved:
        return 1

    print("\nPara descubrir selectores del formulario destino (Fase 3), ejecuta:")
    print(f"  playwright codegen --load-storage={AUTH_STATE_PATH} {target_url}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
