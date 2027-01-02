"""Fase 1: Inicia sesión manualmente en el portal destino y guarda el estado de autenticación.

Uso:
    python web_sync/01_save_session.py

Variables de entorno opcionales (en web_sync/.env o .env de la raíz):
    WEB_SYNC_LOGIN_URL   URL de inicio de sesión del portal destino.
    WEB_SYNC_TARGET_URL  URL del formulario/listado (para sugerir comando codegen).
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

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


def main() -> int:
    login_url = (os.getenv("WEB_SYNC_LOGIN_URL") or DEFAULT_LOGIN_URL).strip()
    target_url = (os.getenv("WEB_SYNC_TARGET_URL") or DEFAULT_TARGET_URL or login_url).strip()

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

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=False)
        context = browser.new_context()
        page = context.new_page()
        page.goto(login_url, wait_until="domcontentloaded")

        input("\n>>> Cuando hayas completado el inicio de sesión, presiona ENTER para guardar auth_state.json... ")

        context.storage_state(path=str(AUTH_STATE_PATH))
        print(f"\n[OK] Sesión guardada en: {AUTH_STATE_PATH}")
        print(f"URL actual al guardar: {page.url}")

        browser.close()

    print("\nPara descubrir selectores del formulario destino (Fase 3), ejecuta:")
    print(f"  playwright codegen --load-storage={AUTH_STATE_PATH} {target_url}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
