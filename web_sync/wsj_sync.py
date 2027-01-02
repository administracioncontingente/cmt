#!/usr/bin/env python3
"""Sincronización todo-en-uno BD (PostgreSQL/Supabase) -> Accredit Solutions (WSJ 2027).

Agrupa en un solo archivo ejecutable:
  - session: guarda/importa cookies y verifica la sesión (ex 01_save_session.py)
  - extract: consulta wsj_poland_bulk_export.sql, calcula postcodes y delta sha256 (ex 02_extract_data.py)
  - sync:    recorre el wizard de 5 pestañas en VisitorReg con Playwright (ex 03_sync_web.py)
  - run:     ejecuta extract y luego sync en un solo comando

Ejemplos:
    python web_sync/wsj_sync.py session --import-cookies
    python web_sync/wsj_sync.py extract --where "p.\"eventData\"->>'registrationNumber' = '437566'"
    python web_sync/wsj_sync.py sync --headed --limit 2 --dry-run
    python web_sync/wsj_sync.py run --where "p.\"eventData\"->>'registrationNumber' = '437566'" --headed --dry-run

No modifica la base de datos: toda la trazabilidad queda en web_sync/logs/.
"""

from __future__ import annotations

import argparse
import csv
import getpass
import hashlib
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

# =============================================================================
# RUTAS Y CONSTANTES COMPARTIDAS
# =============================================================================
BASE_DIR = Path(__file__).resolve().parent
REPO_ROOT = BASE_DIR.parent
AUTH_STATE_PATH = BASE_DIR / "auth_state.json"
DATA_PATH = BASE_DIR / "data_to_sync.json"
LOGS_DIR = BASE_DIR / "logs"
SCREENSHOTS_DIR = LOGS_DIR / "screenshots"
SYNC_LOG_PATH = LOGS_DIR / "sync_log.csv"
SKIPPED_CSV_PATH = LOGS_DIR / "skipped_validation.csv"
EXTRACT_LOG_PATH = LOGS_DIR / "extract_log.csv"
LAST_HASHES_PATH = LOGS_DIR / "last_synced_hashes.json"
POSTCODE_CACHE_PATH = LOGS_DIR / "postcode_cache.json"
BASE_SQL_PATH = REPO_ROOT / "scripts" / "wsj_poland_bulk_export.sql"

DEFAULT_LOGIN_URL = "https://wsj2027.accredit-solutions.com/Registration/Account#"
DEFAULT_TEAM_SEARCH_URL = (
    "https://wsj2027.accredit-solutions.com/Registration/Team"
    "?tenantIdentifier=_vkn3-9B5EOKrDGsHJL5pQ"
)
VISITOR_REG_URL_TEMPLATE = (
    "https://wsj2027.accredit-solutions.com/Registration/Home/VisitorReg"
    "?registrationIdentifier={registration_identifier}&IsFromPrevReg=1"
)

PORTAL_DOMAIN = "wsj2027.accredit-solutions.com"
REQUIRED_AUTH_COOKIE = ".Accredit"
SESSION_STATE_COOKIE = ".Accredit-WORLDSCOUTJAMBOREE-live-SS"
ASPNET_ERROR_MARKERS = (
    "server error in '/'",
    "object reference not set",
    "nullreferenceexception",
)

RECORD_ID_FIELD = "Registration Number"
REQUIRED_CONTINGENT_ROLE = "Participante"
REQUIRED_FIELDS: list[str] = [
    "First Name",
    "Last Name",
    "Email Address / Adresse e-mail",
]
FIELDS_TO_SYNC: list[str] = []

NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"
NOMINATIM_USER_AGENT = "cmt-wsj2027-web-sync/1.0 (administracioncontingente@guiasyscoutschile.cl)"
NOMINATIM_MIN_INTERVAL_SEC = 1.05
_last_nominatim_call_ts = 0.0

TOTAL_WIZARD_TABS = 5  # Tabs 0..4
DELAY_BETWEEN_RECORDS_SEC = 1.5
ACTION_TIMEOUT_MS = 15_000
SEARCH_NUMBER_KEY = "Registration Number"
DIRECT_IDENTIFIER_KEY = "registrationIdentifier"

# =============================================================================
# SELECTORES Y MAPEO DE CAMPOS (VERIFICADOS CON `playwright codegen`)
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
# CÓDIGOS POSTALES BASE POR COMUNA DE CHILE (FALLBACK OFFLINE)
# =============================================================================
CHILE_COMMUNE_POSTCODES: dict[str, str] = {
    # Arica y Parinacota
    "arica": "1000000",
    "camarones": "1040000",
    "putre": "1070000",
    "general lagos": "1080000",
    # Tarapacá
    "iquique": "1100000",
    "alto hospicio": "1130000",
    "pozo almonte": "1180000",
    "pica": "1170000",
    "huara": "1140000",
    "camina": "1150000",
    "colchane": "1160000",
    # Antofagasta
    "antofagasta": "1240000",
    "mejillones": "1310000",
    "sierra gorda": "1320000",
    "taltal": "1300000",
    "calama": "1390000",
    "ollague": "1420000",
    "san pedro de atacama": "1410000",
    "tocopilla": "1340000",
    "maria elena": "1360000",
    # Atacama
    "copiapo": "1530000",
    "caldera": "1570000",
    "tierra amarilla": "1580000",
    "chanaral": "1490000",
    "diego de almagro": "1500000",
    "vallenar": "1610000",
    "alto del carmen": "1650000",
    "freirina": "1630000",
    "huasco": "1640000",
    # Coquimbo
    "la serena": "1700000",
    "coquimbo": "1780000",
    "andacollo": "1750000",
    "la higuera": "1740000",
    "paiguano": "1770000",
    "paihuano": "1770000",
    "vicuna": "1760000",
    "illapel": "1930000",
    "canela": "1960000",
    "los vilos": "1940000",
    "salamanca": "1950000",
    "ovalle": "1840000",
    "combarbala": "1890000",
    "monte patria": "1880000",
    "punitaqui": "1900000",
    "rio hurtado": "1870000",
    # Valparaíso
    "valparaiso": "2340000",
    "casablanca": "2480000",
    "concon": "2510000",
    "juan fernandez": "2600000",
    "puchuncavi": "2500000",
    "quintero": "2490000",
    "vina del mar": "2520000",
    "isla de pascua": "2770000",
    "los andes": "2100000",
    "calle larga": "2130000",
    "rinconada": "2140000",
    "san esteban": "2120000",
    "la ligua": "2030000",
    "cabildo": "2050000",
    "papudo": "2070000",
    "petorca": "2040000",
    "zapallar": "2060000",
    "quillota": "2260000",
    "calera": "2290000",
    "la calera": "2290000",
    "hijuelas": "2310000",
    "la cruz": "2280000",
    "nogales": "2300000",
    "san antonio": "2660000",
    "algarrobo": "2710000",
    "cartagena": "2680000",
    "el quisco": "2700000",
    "el tabo": "2690000",
    "santo domingo": "2720000",
    "san felipe": "2170000",
    "catemu": "2230000",
    "llaillay": "2220000",
    "llay llay": "2220000",
    "panquehue": "2210000",
    "putaendo": "2190000",
    "santa maria": "2200000",
    "quilpue": "2430000",
    "limache": "2240000",
    "olmue": "2330000",
    "villa alemana": "6500000",
    # Metropolitana
    "santiago": "8320000",
    "cerrillos": "9200000",
    "cerro navia": "9080000",
    "conchali": "8540000",
    "el bosque": "8010000",
    "estacion central": "9160000",
    "huechuraba": "8580000",
    "independencia": "8380000",
    "la cisterna": "7970000",
    "la florida": "8240000",
    "la granja": "8780000",
    "la pintana": "8820000",
    "la reina": "7850000",
    "las condes": "7550000",
    "lo barnechea": "7690000",
    "lo espejo": "9120000",
    "lo prado": "8980000",
    "macul": "7810000",
    "maipu": "9250000",
    "nunoa": "7750000",
    "pedro aguirre cerda": "8460000",
    "penalolen": "7910000",
    "providencia": "7500000",
    "pudahuel": "9020000",
    "quilicura": "8700000",
    "quinta normal": "8500000",
    "recoleta": "8420000",
    "renca": "8640000",
    "san joaquin": "8940000",
    "san miguel": "8900000",
    "san ramon": "8860000",
    "vitacura": "7630000",
    "puente alto": "8150000",
    "pirque": "9480000",
    "san jose de maipo": "9460000",
    "colina": "9340000",
    "lampa": "9380000",
    "tiltil": "9420000",
    "san bernardo": "8050000",
    "buin": "9500000",
    "calera de tango": "9560000",
    "paine": "9540000",
    "melipilla": "9580000",
    "alhue": "9650000",
    "curacavi": "9630000",
    "maria pinto": "9620000",
    "san pedro": "9660000",
    "talagante": "9670000",
    "el monte": "9810000",
    "isla de maipo": "9790000",
    "padre hurtado": "9710000",
    "penaflor": "9750000",
    # O'Higgins
    "rancagua": "2820000",
    "codegua": "2900000",
    "coinco": "3010000",
    "coltauco": "3000000",
    "donihue": "3020000",
    "graneros": "2880000",
    "las cabras": "3030000",
    "machali": "2910000",
    "malloa": "2950000",
    "mostazal": "2890000",
    "olivar": "2920000",
    "peumo": "2990000",
    "pichidegua": "2980000",
    "quinta de tilcoco": "2960000",
    "rengo": "2940000",
    "requinoa": "2930000",
    "san vicente": "2970000",
    "pichilemu": "3220000",
    "la estrella": "3250000",
    "litueche": "3240000",
    "marchihue": "3260000",
    "navidad": "3230000",
    "paredones": "3270000",
    "san fernando": "3070000",
    "chepica": "3120000",
    "chimbarongo": "3090000",
    "lolol": "3140000",
    "nancagua": "3110000",
    "palmilla": "3160000",
    "peralillo": "3170000",
    "placilla": "3100000",
    "pumanque": "3150000",
    "santa cruz": "3130000",
    # Maule
    "talca": "3460000",
    "constitucion": "3560000",
    "curepto": "3570000",
    "empedrado": "3540000",
    "maule": "3530000",
    "pelarco": "3500000",
    "pencahue": "3550000",
    "rio claro": "3510000",
    "san clemente": "3520000",
    "san rafael": "3490000",
    "cauquenes": "3690000",
    "chanco": "3720000",
    "pelluhue": "3710000",
    "curico": "3340000",
    "hualane": "3400000",
    "licanten": "3410000",
    "molina": "3380000",
    "rauco": "3430000",
    "romeral": "3370000",
    "sagrada familia": "3390000",
    "teno": "3360000",
    "vichuquen": "3420000",
    "linares": "3580000",
    "colbun": "3610000",
    "longavi": "3620000",
    "parral": "3630000",
    "retiro": "3640000",
    "san javier": "3660000",
    "villa alegre": "3650000",
    "yerbas buenas": "3600000",
    # Ñuble
    "chillan": "3780000",
    "bulnes": "3930000",
    "chillan viejo": "3820000",
    "el carmen": "3900000",
    "pemuco": "3910000",
    "pinto": "3880000",
    "quillon": "3940000",
    "san ignacio": "3890000",
    "yungay": "3920000",
    "quirihue": "4000000",
    "cobquecura": "3990000",
    "coelemu": "3970000",
    "ninhue": "4010000",
    "portezuelo": "3960000",
    "ranquil": "3950000",
    "treguaco": "3980000",
    "san carlos": "3840000",
    "coihueco": "3870000",
    "niquen": "3850000",
    "san fabian": "3860000",
    "san nicolas": "3830000",
    # Biobío
    "concepcion": "4030000",
    "coronel": "4190000",
    "chiguayante": "4100000",
    "florida": "4170000",
    "hualqui": "4180000",
    "lota": "4210000",
    "penco": "4150000",
    "san pedro de la paz": "4130000",
    "santa juana": "4230000",
    "talcahuano": "4260000",
    "tome": "4160000",
    "hualpen": "4600000",
    "lebu": "4350000",
    "arauco": "4360000",
    "canete": "4390000",
    "contulmo": "4400000",
    "curanilahue": "4370000",
    "los alamos": "4380000",
    "tirua": "4410000",
    "los angeles": "4440000",
    "antuco": "4490000",
    "cabrero": "4470000",
    "laja": "4560000",
    "mulchen": "4530000",
    "nacimiento": "4550000",
    "negrete": "4540000",
    "quilaco": "4520000",
    "quilleco": "4500000",
    "san rosendo": "4570000",
    "santa barbara": "4510000",
    "tucapel": "4480000",
    "yumbel": "4580000",
    "alto biobio": "4590000",
    # La Araucanía
    "temuco": "4780000",
    "carahue": "5010000",
    "cunco": "4890000",
    "curarrehue": "4910000",
    "freire": "4940000",
    "galvarino": "5030000",
    "gorbea": "4960000",
    "lautaro": "4860000",
    "loncoche": "4970000",
    "melipeuco": "4900000",
    "nueva imperial": "5020000",
    "padre las casas": "4850000",
    "perquenco": "4870000",
    "pitrufquen": "4950000",
    "pucon": "4920000",
    "saavedra": "5000000",
    "teodoro schmidt": "4990000",
    "tolten": "4980000",
    "vilcun": "4880000",
    "villarrica": "4930000",
    "cholchol": "5040000",
    "angol": "4650000",
    "collipulli": "4680000",
    "curacautin": "4700000",
    "ercilla": "4710000",
    "lonquimay": "4690000",
    "los sauces": "4760000",
    "lumaco": "4740000",
    "puren": "4750000",
    "renaico": "4670000",
    "traiguen": "4730000",
    "victoria": "4720000",
    # Los Ríos
    "valdivia": "5090000",
    "corral": "5190000",
    "lanco": "5160000",
    "los lagos": "5170000",
    "mafil": "5150000",
    "mariquina": "5140000",
    "paillaco": "5180000",
    "panguipulli": "5210000",
    "la union": "5220000",
    "futrono": "5260000",
    "lago ranco": "5250000",
    "rio bueno": "5240000",
    # Los Lagos
    "puerto montt": "5480000",
    "calbuco": "5570000",
    "cochamo": "5560000",
    "fresia": "5600000",
    "frutillar": "5620000",
    "los muermos": "5590000",
    "llanquihue": "5610000",
    "maullin": "5580000",
    "puerto varas": "5550000",
    "castro": "5700000",
    "ancud": "5710000",
    "chonchi": "5770000",
    "curaco de velez": "5750000",
    "dalcahue": "5730000",
    "puqueldon": "5760000",
    "queilen": "5780000",
    "quellon": "5790000",
    "quemchi": "5720000",
    "quinchao": "5740000",
    "osorno": "5290000",
    "puerto octay": "5370000",
    "purranque": "5380000",
    "puyehue": "5360000",
    "rio negro": "5390000",
    "san juan de la costa": "5400000",
    "san pablo": "5350000",
    "chaiten": "5850000",
    "futaleufu": "5870000",
    "hualaihue": "5860000",
    "palena": "5880000",
    # Aysén
    "coyhaique": "5950000",
    "coihaique": "5950000",
    "lago verde": "5970000",
    "aysen": "6000000",
    "puerto aysen": "6000000",
    "cisnes": "6010000",
    "guaitecas": "6020000",
    "cochrane": "6100000",
    "o higgins": "6110000",
    "tortel": "6120000",
    "chile chico": "6050000",
    "rio ibanez": "6060000",
    # Magallanes
    "punta arenas": "6200000",
    "laguna blanca": "6240000",
    "rio verde": "6250000",
    "san gregorio": "6260000",
    "cabo de hornos": "6350000",
    "puerto williams": "6350000",
    "antartica": "6360000",
    "porvenir": "6300000",
    "primavera": "6310000",
    "timaukel": "6320000",
    "natales": "6160000",
    "puerto natales": "6160000",
    "torres del paine": "6170000",
}


# =============================================================================
# UTILIDADES COMUNES
# =============================================================================
def _load_env() -> None:
    from dotenv import load_dotenv

    load_dotenv(BASE_DIR / ".env")
    load_dotenv(REPO_ROOT / ".env")


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe_filename(value: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", value).strip("_") or "unknown"


def _load_json_dict(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    with path.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    return data if isinstance(data, dict) else {}


def _save_json_atomic(path: Path, data: Any, *, sort_keys: bool = True) -> None:
    tmp_path = path.with_suffix(".json.tmp")
    with tmp_path.open("w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=2, sort_keys=sort_keys)
    tmp_path.replace(path)


def _normalize_geo_text(value: object) -> str:
    if value is None:
        return ""
    text = unicodedata.normalize("NFKD", str(value))
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def lookup_commune_postcode(*candidates: object) -> str:
    for raw in candidates:
        if raw is None:
            continue
        raw_str = str(raw).strip()
        if not raw_str:
            continue
        parts = [p.strip() for p in re.split(r"\s+-\s+|,", raw_str) if p.strip()]
        for part in parts + [raw_str]:
            norm = _normalize_geo_text(part)
            if norm in CHILE_COMMUNE_POSTCODES:
                return CHILE_COMMUNE_POSTCODES[norm]
    return ""


# =============================================================================
# MÓDULO 1: MANEJO DE SESIÓN (`session`)
# =============================================================================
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


def _upsert_cookie(
    cookies: list[dict[str, Any]],
    name: str,
    value: str,
    *,
    http_only: bool,
) -> None:
    new_cookie: dict[str, Any] = {
        "name": name,
        "value": _clean_cookie_value(value),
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


def _has_required_auth_cookie(auth_state_path: Path) -> tuple[bool, list[str]]:
    if not auth_state_path.exists():
        return False, []
    with auth_state_path.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    cookies = data.get("cookies", []) if isinstance(data, dict) else []
    names = sorted({str(c.get("name")) for c in cookies if isinstance(c, dict) and c.get("name")})
    return REQUIRED_AUTH_COOKIE in names, names


def _assert_no_aspnet_error(page: Any) -> None:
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


def _verify_saved_session(target_url: str) -> bool:
    from playwright.sync_api import sync_playwright

    print(f"\nVerificando sesión guardada en: {target_url}")
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            try:
                context = browser.new_context(storage_state=str(AUTH_STATE_PATH))
                page = context.new_page()
                page.goto(target_url, wait_until="domcontentloaded", timeout=ACTION_TIMEOUT_MS)

                current_url = page.url
                if "/account" in current_url.lower():
                    print(
                        f"[ERROR] La sesión redirigió al login ({current_url}). "
                        "Verifica que la cookie .Accredit esté vigente.",
                        file=sys.stderr,
                    )
                    return False

                _assert_no_aspnet_error(page)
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


def cmd_session(import_cookies: bool = False, skip_verify: bool = False) -> int:
    _load_env()
    login_url = (os.getenv("WEB_SYNC_LOGIN_URL") or DEFAULT_LOGIN_URL).strip()
    target_url = (os.getenv("WEB_SYNC_TARGET_URL") or DEFAULT_TEAM_SEARCH_URL or login_url).strip()

    if import_cookies:
        state = _load_auth_state(AUTH_STATE_PATH)
        cookies: list[dict[str, Any]] = state["cookies"]

        print("=== Importación local de cookies a web_sync/auth_state.json ===")
        print("En tu Chrome normal (donde el portal sí carga bien):")
        print(f"  1. Presiona F12 -> Application (Aplicación) -> Cookies -> https://{PORTAL_DOMAIN}")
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
            c.get("name") for c in cookies if c.get("domain") == PORTAL_DOMAIN and c.get("name")
        }
        for optional_name in ("culture", "filtered-tenants"):
            if optional_name not in existing_names:
                opt_val = _clean_cookie_value(
                    input(f"Valor de {optional_name} (opcional, ENTER para omitir): ")
                )
                if opt_val:
                    _upsert_cookie(cookies, optional_name, opt_val, http_only=False)

        _save_json_atomic(AUTH_STATE_PATH, state, sort_keys=False)
        saved_names = sorted({str(c.get("name")) for c in cookies if c.get("name")})
        print(f"\n[OK] auth_state.json actualizado en: {AUTH_STATE_PATH}")
        print(f"Cookies guardadas (solo nombres): {saved_names}")

        if skip_verify:
            print("Verificación omitida (--skip-verify).")
            return 0
        return 0 if _verify_saved_session(target_url) else 1

    from playwright.sync_api import sync_playwright

    print(f"Abriendo Chromium visible en: {login_url}")
    print("Inicia sesión manualmente (incluyendo 2FA / CAPTCHA si aplica).")

    saved = False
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
            print(f"\n[OK] Sesión guardada en: {AUTH_STATE_PATH}")
            print(f"Cookies guardadas (solo nombres): {cookie_names}")
            print(f"URL actual al guardar: {page.url}")
            break

        browser.close()

    return 0 if saved else 1


# =============================================================================
# MÓDULO 2: EXTRACCIÓN, POSTCODES Y DELTA (`extract`)
# =============================================================================
def _clean_pg_dsn(raw_url: str) -> str:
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
        raise RuntimeError("No se encontró DIRECT_URL ni DATABASE_URL en el entorno (.env).")
    return _clean_pg_dsn(raw.strip())


def _normalize_where_clause(raw_where: str) -> str:
    cleaned = raw_where.strip().rstrip(";").strip()
    return re.sub(r"^\s*WHERE\s+", "", cleaned, flags=re.IGNORECASE)


def _build_query_with_where(user_where: str) -> str:
    if not BASE_SQL_PATH.exists():
        raise FileNotFoundError(f"No se encontró {BASE_SQL_PATH}")

    base_sql = BASE_SQL_PATH.read_text(encoding="utf-8").strip().rstrip(";")

    where_anchor = 'AND p."status" <> \'RETIRADO\''
    if where_anchor not in base_sql:
        raise RuntimeError(
            f"No se encontró el ancla '{where_anchor}' en {BASE_SQL_PATH}."
        )

    extra_filters = [f'AND p."contingentRole" = \'{REQUIRED_CONTINGENT_ROLE}\'']
    where_expr = _normalize_where_clause(user_where)
    if where_expr:
        extra_filters.append(f"AND ({where_expr})")
    injected_where = where_anchor + "\n    " + "\n    ".join(extra_filters)
    base_sql = base_sql.replace(where_anchor, injected_where, 1)

    select_anchor = ")\nSELECT\n"
    if select_anchor not in base_sql:
        raise RuntimeError(f"No se encontró el ancla del SELECT final en {BASE_SQL_PATH}.")

    reg_num_expr = (
        "  CASE\n"
        '    WHEN jsonb_typeof(b."eventData") = \'object\'\n'
        '    THEN NULLIF(TRIM(COALESCE(b."eventData" ->> \'registrationNumber\', \'\')), \'\')\n'
        "    ELSE NULL\n"
        '  END AS "Registration Number",\n'
    )
    return base_sql.replace(select_anchor, f")\nSELECT\n{reg_num_expr}", 1)


def _clean_postcode(value: Any) -> str:
    if value is None:
        return ""
    text = str(value).strip()
    if not text or text == "0":
        return ""
    digits = re.sub(r"\D+", "", text)
    return digits if digits and digits != "0" else ""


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
    query_parts = [p.strip() for p in (address, city, state, "Chile") if p and p.strip()]
    if len(query_parts) <= 1:
        return "", False

    query_text = ", ".join(query_parts)
    cache_key = _normalize_geo_text(query_text)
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
            raw_pc = str((payload[0].get("address") or {}).get("postcode") or "")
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
    existing = _clean_postcode(existing_value)
    if existing:
        stats["db"] += 1
        return existing, False

    city_part = _first_city_part(city)
    state_part = _first_city_part(state)
    addr_str = str(address or "").strip()

    if fallback_postcode:
        norm_addr = _normalize_geo_text(addr_str)
        norm_fb_addr = _normalize_geo_text(fallback_addr)
        if norm_addr and norm_fb_addr and norm_addr == norm_fb_addr:
            stats["participant_reuse"] += 1
            return fallback_postcode, False

        norm_city = _normalize_geo_text(city_part)
        fb_cities = {
            _normalize_geo_text(_first_city_part(fallback_city)),
            _normalize_geo_text(_first_city_part(fallback_state)),
        } - {""}
        if norm_city and norm_city in fb_cities:
            stats["participant_reuse"] += 1
            return fallback_postcode, False

    nom_pc, dirty = _lookup_nominatim_postcode(
        addr_str, city_part, state_part, cache, allow_live=allow_live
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
    cache = postcode_cache if postcode_cache is not None else {}
    stats = (
        postcode_stats
        if postcode_stats is not None
        else {"db": 0, "participant_reuse": 0, "nominatim": 0, "commune_fallback": 0, "missing": 0}
    )
    enriched = dict(row)
    dirty_any = False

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


def validate_row(record_id: str, payload: dict[str, Any]) -> tuple[bool, str]:
    if not record_id:
        return False, "MISSING_REGISTRATION_NUMBER"
    if not record_id.isdigit():
        return False, f"INVALID_REGISTRATION_NUMBER:{record_id}"
    for field in REQUIRED_FIELDS:
        value = payload.get(field)
        if value is None or (isinstance(value, str) and not value.strip()):
            return False, f"MISSING_REQUIRED_FIELD:{field}"
    return True, ""


def _compute_payload_hash(payload: dict[str, Any]) -> str:
    canonical = json.dumps(
        payload, sort_keys=True, ensure_ascii=False, default=str, separators=(",", ":")
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _append_skipped_rows(rows: list[tuple[str, str, str]]) -> None:
    if not rows:
        return
    exists = SKIPPED_CSV_PATH.exists() and SKIPPED_CSV_PATH.stat().st_size > 0
    with SKIPPED_CSV_PATH.open("a", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        if not exists:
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
    exists = EXTRACT_LOG_PATH.exists() and EXTRACT_LOG_PATH.stat().st_size > 0
    with EXTRACT_LOG_PATH.open("a", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        if not exists:
            writer.writerow(
                ["timestamp", "status", "where_clause", "matched_count", "skipped_count", "unchanged_count", "ready_count"]
            )
        writer.writerow(
            [timestamp, status, where_clause or "(sin filtro adicional)", matched_count, skipped_count, unchanged_count, ready_count]
        )


def _prompt_where_clause() -> str:
    print("\n--- Filtro SQL (WHERE) ---")
    print('La consulta base ya aplica: e."code" = \'WSJ-2027\' AND p."status" <> \'RETIRADO\' AND p."contingentRole" = \'Participante\'')
    print('Alias disponibles: p = "Participant", m = "MedicalRecord", l = "ParticipantLogistics", e = "Event"')
    print("Ejemplo: p.\"eventData\"->>'registrationNumber' = '437566'")
    print("Deja vacío y presiona ENTER para incluir todos los Participantes no retirados.\n")
    return input("WHERE adicional> ").strip()


def cmd_extract(where: str | None = None, yes: bool = False, no_nominatim: bool = False) -> int:
    import psycopg2
    import psycopg2.extras

    _load_env()
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)

    user_where = where if where is not None else _prompt_where_clause()
    query = _build_query_with_where(user_where)
    count_query = f"SELECT COUNT(*) AS total FROM (\n{query}\n) AS wsj_export"

    dsn = _get_db_dsn()
    with psycopg2.connect(dsn) as conn:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(count_query)
            count_row = cur.fetchone()
            matched_count = int(count_row["total"]) if count_row else 0

            print("\n=== Previsualización del WHERE ===")
            print(f"Filtro aplicado:  {user_where or '(ninguno - todos los Participantes no retirados)'}")
            print(f"Registros devueltos por el WHERE: {matched_count}")

            if matched_count == 0:
                _append_extract_log(user_where, 0, 0, 0, 0, "NO_MATCHES", _utc_now_iso())
                print("No hay registros que coincidan con el filtro. Saliendo sin cambios.")
                return 0

            if not yes:
                confirm = input(
                    f"\n¿Confirmas continuar con la extracción de estos {matched_count} registros? [s/N]: "
                ).strip().lower()
                if confirm not in {"s", "si", "sí", "y", "yes"}:
                    _append_extract_log(user_where, matched_count, 0, 0, 0, "CANCELLED", _utc_now_iso())
                    print("Operación cancelada por el usuario.")
                    return 0

            cur.execute(query)
            raw_rows = [dict(r) for r in cur.fetchall()]

    last_hashes = _load_json_dict(LAST_HASHES_PATH)
    postcode_cache = _load_json_dict(POSTCODE_CACHE_PATH)
    postcode_cache_dirty = False
    postcode_stats = {"db": 0, "participant_reuse": 0, "nominatim": 0, "commune_fallback": 0, "missing": 0}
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
            allow_nominatim=not no_nominatim,
            postcode_stats=postcode_stats,
        )
        postcode_cache_dirty = postcode_cache_dirty or cache_changed
        mapped = {k: (v.isoformat() if isinstance(v, datetime) else v) for k, v in raw_mapped.items()}
        is_valid, reason = validate_row(record_id, mapped)
        if not is_valid:
            skipped_rows.append((record_id or "<EMPTY>", reason, run_ts))
            continue

        seen_ids.add(record_id)
        payload_hash = _compute_payload_hash(mapped)

        if last_hashes.get(record_id) == payload_hash:
            skipped_unchanged += 1
            continue

        to_sync.append({"record_id": record_id, "payload_hash": payload_hash, "payload": mapped})

    if postcode_cache_dirty:
        _save_json_atomic(POSTCODE_CACHE_PATH, postcode_cache)

    _append_skipped_rows(skipped_rows)
    _append_extract_log(
        user_where, len(raw_rows), len(skipped_rows), skipped_unchanged, len(to_sync), "EXTRACTED", run_ts
    )

    with DATA_PATH.open("w", encoding="utf-8") as fh:
        json.dump(to_sync, fh, ensure_ascii=False, indent=2, default=str)

    print("\n=== Resumen de Extracción ===")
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
    print(f"Salida generada:            {DATA_PATH}")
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
                "Postcode": item["payload"].get("Postcode"),
                "Guardian - Postcode": item["payload"].get("Guardian - Postcode"),
                "total_fields": len(item["payload"]),
            }
            for item in to_sync[:2]
        ]
        print("\n=== Muestra (hasta 2 registros) ===")
        print(json.dumps(sample, ensure_ascii=False, indent=2, default=str))

    return 0


# =============================================================================
# MÓDULO 3: SINCRONIZACIÓN WEB VÍA PLAYWRIGHT (`sync`)
# =============================================================================
def _load_successful_sync_pairs() -> set[tuple[str, str]]:
    if not SYNC_LOG_PATH.exists():
        return set()
    done: set[tuple[str, str]] = set()
    with SYNC_LOG_PATH.open("r", encoding="utf-8", newline="") as fh:
        for row in csv.DictReader(fh):
            if row.get("status") in {"SUCCESS", "SKIPPED_NO_DIFF"}:
                rid = (row.get("record_id") or "").strip()
                ph = (row.get("payload_hash") or "").strip()
                if rid and ph:
                    done.add((rid, ph))
    return done


def _append_sync_log(record_id: str, payload_hash: str, status: str, error_msg: str = "") -> None:
    exists = SYNC_LOG_PATH.exists() and SYNC_LOG_PATH.stat().st_size > 0
    with SYNC_LOG_PATH.open("a", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        if not exists:
            writer.writerow(["record_id", "payload_hash", "status", "timestamp", "error_msg"])
        writer.writerow([record_id, payload_hash, status, _utc_now_iso(), error_msg])


def _resolve_locator(page: Any, spec: dict[str, Any]) -> Any:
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
    return str(value).strip().lower() in {"true", "1", "yes", "si", "sí"}


def _open_participant_form(
    page: Any,
    record_id: str,
    payload: dict[str, Any],
    team_url: str = DEFAULT_TEAM_SEARCH_URL,
) -> None:
    direct_id = str(payload.get(DIRECT_IDENTIFIER_KEY) or "").strip()
    if direct_id:
        url = VISITOR_REG_URL_TEMPLATE.format(registration_identifier=direct_id)
        page.goto(url, wait_until="domcontentloaded", timeout=ACTION_TIMEOUT_MS)
    else:
        if "/registration/team" not in page.url.lower():
            print(f"[DEBUG] Navegando al buscador: {team_url} (desde {page.url})")
            page.goto(team_url, wait_until="domcontentloaded", referer=DEFAULT_LOGIN_URL, timeout=ACTION_TIMEOUT_MS)
        if "/account" in page.url.lower():
            raise RuntimeError(
                "La sesión expiró y redirigió al login. "
                "Vuelve a ejecutar: python web_sync/wsj_sync.py session --import-cookies"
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

    if "/account" in page.url.lower():
        raise RuntimeError(
            "La sesión expiró y redirigió al login. "
            "Vuelve a ejecutar: python web_sync/wsj_sync.py session --import-cookies"
        )
    _assert_no_aspnet_error(page)

    if SELECTORS.get("form_ready_marker"):
        _resolve_locator(page, SELECTORS["form_ready_marker"]).wait_for(
            state="visible", timeout=ACTION_TIMEOUT_MS
        )


def _sync_single_record(
    page: Any,
    record_id: str,
    payload: dict[str, Any],
    dry_run: bool,
    team_url: str = DEFAULT_TEAM_SEARCH_URL,
) -> tuple[str, str]:
    from playwright.sync_api import TimeoutError as PlaywrightTimeoutError

    _open_participant_form(page, record_id, payload, team_url=team_url)

    mappings_by_tab: dict[int, list[dict[str, Any]]] = {}
    for mapping in FIELD_MAPPINGS:
        if mapping["payload_key"] in payload:
            mappings_by_tab.setdefault(int(mapping.get("tab", 0)), []).append(mapping)

    if not mappings_by_tab:
        return "SKIPPED_NO_DIFF", "Ninguno de los campos mapeados está presente en el payload"

    max_tab_to_visit = max(mappings_by_tab.keys())
    changes_applied = 0
    changed_fields: list[str] = []

    for tab_idx in range(TOTAL_WIZARD_TABS):
        for mapping in mappings_by_tab.get(tab_idx, []):
            key = mapping["payload_key"]
            field_type = mapping.get("type", "text")
            locator = _resolve_locator(page, mapping["selector"])
            locator.wait_for(state="visible", timeout=ACTION_TIMEOUT_MS)

            raw_target = payload.get(key)
            if field_type == "checkbox":
                target_val = "true" if _to_bool(raw_target) else "false"
                current_val = "true" if locator.is_checked() else "false"
            else:
                target_val = "" if raw_target is None else str(raw_target).strip()
                current_val = (locator.input_value() or "").strip()

            if current_val == target_val:
                continue

            if field_type == "checkbox":
                locator.set_checked(_to_bool(target_val))
            elif field_type == "select":
                try:
                    locator.select_option(label=target_val)
                except PlaywrightTimeoutError:
                    locator.select_option(value=target_val)
            else:
                locator.fill(target_val)

            changes_applied += 1
            changed_fields.append(key)

        if tab_idx >= max_tab_to_visit and changes_applied == 0:
            return "SKIPPED_NO_DIFF", "Formulario ya refleja los valores esperados"

        if dry_run and tab_idx >= max_tab_to_visit:
            return "DRY_RUN", f"{changes_applied} campo(s) completados sin guardar ({', '.join(changed_fields[:5])})"

        if tab_idx < TOTAL_WIZARD_TABS - 1:
            next_btn = _resolve_locator(page, SELECTORS["next_button"])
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
        _resolve_locator(page, SELECTORS["success_indicator"]).wait_for(
            state="visible", timeout=ACTION_TIMEOUT_MS
        )
    else:
        page.wait_for_url(lambda url: "/VisitorReg" not in url, timeout=ACTION_TIMEOUT_MS)

    return "SUCCESS", f"{changes_applied} campo(s) actualizados ({', '.join(changed_fields[:5])})"


def cmd_sync(
    *,
    headed: bool = False,
    limit: int | None = None,
    dry_run: bool = False,
    yes: bool = False,
    interactive_login: bool = False,
    cdp_url: str | None = None,
) -> int:
    from playwright.sync_api import sync_playwright

    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)

    if not interactive_login and not cdp_url:
        if not AUTH_STATE_PATH.exists():
            print(
                f"[ERROR] No se encontró {AUTH_STATE_PATH}.\n"
                "Ejecuta primero: python web_sync/wsj_sync.py session --import-cookies",
                file=sys.stderr,
            )
            return 1
        has_auth_cookie, cookie_names = _has_required_auth_cookie(AUTH_STATE_PATH)
        if not has_auth_cookie:
            print(
                f"[ERROR] Falta la cookie de autenticación '{REQUIRED_AUTH_COOKIE}' en {AUTH_STATE_PATH}.\n"
                f"Cookies encontradas (solo nombres): {cookie_names}\n"
                "Importa tus cookies desde Chrome con:\n"
                "  python web_sync/wsj_sync.py session --import-cookies",
                file=sys.stderr,
            )
            return 1

    if not DATA_PATH.exists():
        print(
            f"[ERROR] No existe {DATA_PATH}. Ejecuta primero: python web_sync/wsj_sync.py extract",
            file=sys.stderr,
        )
        return 1

    with DATA_PATH.open("r", encoding="utf-8") as fh:
        records = json.load(fh)
    if not isinstance(records, list):
        raise ValueError(f"{DATA_PATH} debe contener una lista JSON de registros.")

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

    if limit is not None:
        pending = pending[: max(0, limit)]

    if cdp_url:
        browser_mode = "Chrome real (--cdp-url)"
    elif interactive_login:
        browser_mode = "visible (--interactive-login)"
    elif headed:
        browser_mode = "visible (--headed)"
    else:
        browser_mode = "headless"

    print("=== Plan de Sincronización ===")
    print(f"Total en data_to_sync.json:    {len(records)}")
    print(f"Omitidos (ya sincronizados):   {skipped_already_synced}")
    print(f"A procesar en esta corrida:    {len(pending)}")
    print(f"Modo:                          {'DRY-RUN (sin guardar)' if dry_run else 'ESCRITURA REAL'}")
    print(f"Navegador:                     {browser_mode}")

    if not pending:
        print("No hay registros pendientes por sincronizar.")
        return 0

    if not dry_run and not yes:
        confirm = input(
            f"\n¿Confirmas aplicar cambios en el sitio web para estos {len(pending)} registros? [s/N]: "
        ).strip().lower()
        if confirm not in {"s", "si", "sí", "y", "yes"}:
            print("Ejecución cancelada por el usuario.")
            return 0

    counts = {"SUCCESS": 0, "SKIPPED_NO_DIFF": 0, "DRY_RUN": 0, "FAILED": 0}
    with sync_playwright() as p:
        active_team_url = DEFAULT_TEAM_SEARCH_URL
        owns_browser = not bool(cdp_url)

        if cdp_url:
            print(f"[INFO] Conectando a Chrome real vía CDP: {cdp_url}")
            browser = p.chromium.connect_over_cdp(cdp_url)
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
        else:
            browser = p.chromium.launch(headless=not (headed or interactive_login))
            if interactive_login:
                context = browser.new_context()
                page = context.new_page()
                page.set_default_timeout(ACTION_TIMEOUT_MS)
                page.goto(DEFAULT_LOGIN_URL, wait_until="domcontentloaded")
                print("\nInicia sesión en Chromium y navega hasta ver el buscador de participantes:")
                print(f"  {DEFAULT_TEAM_SEARCH_URL}")
                input(">>> Cuando ya veas la lista/buscador sin errores, presiona ENTER para continuar... ")
                for pg in reversed(context.pages):
                    if "/registration/team" in pg.url.lower():
                        page = pg
                        page.set_default_timeout(ACTION_TIMEOUT_MS)
                        active_team_url = page.url
                        break
                live_names = sorted({str(c.get("name")) for c in context.cookies() if c.get("name")})
                if REQUIRED_AUTH_COOKIE in live_names:
                    context.storage_state(path=str(AUTH_STATE_PATH))
                else:
                    print(
                        f"[AVISO] No se encontró '{REQUIRED_AUTH_COOKIE}'; no se sobrescribió auth_state.json."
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
                        page, rid, payload, dry_run, team_url=active_team_url
                    )
                    counts[status] = counts.get(status, 0) + 1
                    if status in {"SUCCESS", "SKIPPED_NO_DIFF"}:
                        last_hashes[rid] = ph
                        _save_json_atomic(LAST_HASHES_PATH, last_hashes)
                        _append_sync_log(rid, ph, status, "" if status == "SUCCESS" else detail)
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

    print("\n=== Resumen Final ===")
    for key, val in counts.items():
        if val or key in {"SUCCESS", "SKIPPED_NO_DIFF", "FAILED"}:
            print(f"{key:18s}: {val}")
    print(f"Log persistente:   {SYNC_LOG_PATH}")
    return 0 if counts["FAILED"] == 0 else 1


# =============================================================================
# CLI PRINCIPAL
# =============================================================================
def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Sincronización todo-en-uno BD (Supabase/PostgreSQL) -> Accredit Solutions (WSJ 2027)."
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_sess = sub.add_parser("session", help="Guarda o importa la sesión autenticada.")
    p_sess.add_argument("--import-cookies", action="store_true", help="Importa cookies desde Chrome DevTools (entrada oculta).")
    p_sess.add_argument("--skip-verify", action="store_true", help="Omite la verificación headless tras importar.")

    p_ext = sub.add_parser("extract", help="Extrae datos desde la BD, resuelve postcodes y genera data_to_sync.json.")
    p_ext.add_argument("--where", type=str, default=None, help="Condición SQL adicional.")
    p_ext.add_argument("--yes", action="store_true", help="Omite confirmación interactiva del conteo.")
    p_ext.add_argument("--no-nominatim", action="store_true", help="Usa solo BD, caché y código base de comuna.")

    p_sync = sub.add_parser("sync", help="Sincroniza data_to_sync.json hacia Accredit Solutions.")
    p_sync.add_argument("--headed", action="store_true", help="Abre Chromium visible.")
    p_sync.add_argument("--limit", type=int, default=None, help="Máximo de registros a procesar.")
    p_sync.add_argument("--dry-run", action="store_true", help="Completa campos sin presionar Finish.")
    p_sync.add_argument("--yes", action="store_true", help="Omite confirmación previa a escritura real.")
    p_sync.add_argument("--interactive-login", action="store_true", help="Inicia sesión en vivo en Chromium.")
    p_sync.add_argument("--cdp-url", type=str, default=None, help="Conecta a Chrome real por CDP (ej: http://127.0.0.1:9222).")

    p_run = sub.add_parser("run", help="Ejecuta extract y luego sync en un solo comando.")
    p_run.add_argument("--where", type=str, default=None, help="Condición SQL adicional.")
    p_run.add_argument("--no-nominatim", action="store_true", help="Usa solo BD, caché y código base de comuna.")
    p_run.add_argument("--headed", action="store_true", help="Abre Chromium visible.")
    p_run.add_argument("--limit", type=int, default=None, help="Máximo de registros a procesar.")
    p_run.add_argument("--dry-run", action="store_true", help="Completa campos sin presionar Finish.")
    p_run.add_argument("--yes", action="store_true", help="Omite confirmaciones interactivas.")
    p_run.add_argument("--interactive-login", action="store_true", help="Inicia sesión en vivo en Chromium.")
    p_run.add_argument("--cdp-url", type=str, default=None, help="Conecta a Chrome real por CDP.")
    return parser


def main() -> int:
    args = _build_parser().parse_args()
    if args.command == "session":
        return cmd_session(import_cookies=args.import_cookies, skip_verify=args.skip_verify)
    if args.command == "extract":
        return cmd_extract(where=args.where, yes=args.yes, no_nominatim=args.no_nominatim)
    if args.command == "sync":
        return cmd_sync(
            headed=args.headed,
            limit=args.limit,
            dry_run=args.dry_run,
            yes=args.yes,
            interactive_login=args.interactive_login,
            cdp_url=args.cdp_url,
        )
    if args.command == "run":
        rc = cmd_extract(where=args.where, yes=args.yes, no_nominatim=args.no_nominatim)
        if rc != 0:
            return rc
        return cmd_sync(
            headed=args.headed,
            limit=args.limit,
            dry_run=args.dry_run,
            yes=args.yes,
            interactive_login=args.interactive_login,
            cdp_url=args.cdp_url,
        )
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
