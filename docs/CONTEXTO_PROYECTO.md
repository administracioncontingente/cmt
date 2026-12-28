# Contexto del Proyecto — Gestión de Contingente (AGSCH / CMT)

Documento de traspaso y referencia técnica para continuar el desarrollo desde cualquier máquina o Remote Project de Antigravity.

> **Última actualización:** 28 de diciembre de 2026 (commit de referencia en `master`: `9834752`).

---

## 1. Infraestructura y Despliegue (No duplicar)
- **Repositorio GitHub:** `administracioncontingente/cmt` (rama principal: `master`).
- **Hosting / Deploy:** Vercel (`agsch/cmt-daqj`), con auto-deploy desde `master`.
- **URLs de producción:** `https://cmt-agsch.vercel.app` (principal) y `https://cmt-daqj.vercel.app`.
- **Base de datos:** PostgreSQL en Supabase (esquema gestionado con Prisma 6.4.1).
- **Tareas programadas (Vercel Schedules):** `vercel.json` + `@vercel/schedules` ejecuta diariamente `recalculate-debt-daily` (`0 5 * * *`, zona horaria `America/Santiago`) invocando `src/app/api/schedules/recalculate-debt/route.ts` para recalcular `dueToDateUSD`, `debtToDateUSD` y `financialStatusSheet` de participantes no-`RETIRADO`.
- **Variables de entorno:** `.env` y `.env.local` están ignorados por Git (`.gitignore`). En un nuevo entorno remoto que necesite acceso a BD o APIs externas, copiar las variables desde **Vercel (`agsch/cmt-daqj` → Settings → Environment Variables)** o desde el `.env` local. `GOOGLE_FORMS_WEBHOOK_SECRET` y `FILLOUT_WEBHOOK_SECRET` ya están configurados en Vercel (`agsch/cmt-daqj`) como variables tipo `sensitive` en `production` y `preview`.

---

## 2. Stack Técnico
- **Framework:** Next.js `16.4.6` (App Router) + React `19.3.0` + TypeScript `5`.
- **Estilos:** Tailwind CSS `4.3.3` + `lucide-react`.
- **ORM / BD:** Prisma `^6.4.1` (`@prisma/client`) sobre PostgreSQL (`pg`).
- **Autenticación:** JWT con `jose` y hashes con `bcryptjs` (sesión admin + portal de participantes mediante magic links, OTP por correo de 6 dígitos, tokens de dispositivo de 90 días y OTP médico).
- **Mapas, Push y App Móvil:** `@googlemaps/js-api-loader` + `@googlemaps/markerclusterer`, respaldo gratuito `leaflet` + `supercluster` (OpenStreetMap), `web-push` (VAPID) y app nativa Expo SDK 52 / React Native en `mobile/`.
- **Utilidades:** `xlsx` (importación/exportación Excel), `qrcode`, `pdf-lib` + `@pdf-lib/fontkit` (generación de PDFs Unicode con fuentes `LiberationSans` en `src/assets/fonts/`), `@vercel/schedules` (cron diario).
- **Comandos clave:**
  - `npm run lint` (`eslint`)
  - `npx tsc --noEmit`
  - `npm run build` (`prisma generate && next build`)
  - `npx prisma db push` (para sincronizar cambios de `prisma/schema.prisma` con Supabase)
  - `node scripts/verify_geolocation.mjs` (suite de verificación de geolocalización, permisos y tokens)

---

## 3. Eventos y Estado Actual de Datos en Supabase (corte 28-12-2026)
Eventos registrados en BD:
- `WSJ-2027` — 26° World Scout Jamboree • Polonia 2027 (evento principal activo)
- `PAXTU-2026` — Campamento Nacional Paxtu • Chile 2026
- `MOOT-2029` — 17° World Scout Moot • Portugal 2029

**Participantes y finanzas (`WSJ-2027`):**
- **1.361 participantes** totales: **`991` `CONFIRMADO`** y **`370` `RETIRADO`**.
- **Situación financiera (`financialStatusSheet`):** **`Total Pagado`: 887**, **`BAJA`: 369**, **`Moroso`: 71** (`70` activos + `1` `RETIRADO`), **`Sobrepago`: 34**, **`Adeuda`: 0**.
- **Planes de pago (`PaymentPlan` + `InstallmentSchedule`):** **65 planes** (`A` a `P`, `J` y `X1` por categoría `PARTICIPANTE` → `JOVEN`, `RESPONSABLE` → `DIRIGENTE`, `IST`, `CMT`) y **379 cuotas** en USD.
- **Pagos (`Payment`):** **6.345 registros** totales.
- **Estructura territorial normalizada:** **28** `ScoutZone`, **107** `ScoutDistrict` y **650** `ScoutGroup` (`1.361` participantes con `scoutZoneId`, `1.358` con `scoutDistrictId` y `1.357` con `scoutGroupId`).
- **Nombre alternativo (`chosenName`):** **516** participantes con valor registrado.
- **Pasaportes:** `passportType`: **901**, `passportCountry`: **713**, `passportNumber`: **533** (`462` `CONFIRMADO` sin número), `passportIssuedAt`: **531**, `passportExpiresAt`: **531**, `passportImageUrl`: **474**.
- **Domicilio normalizado y coordenadas:** **`991 / 991` `CONFIRMADO`** con `address`, `commune`, `homeLatitude` y `homeLongitude` poblados (`0` confirmados pendientes); **`1`** participante con GPS on-demand (`Participant.lat` / `Participant.lon`).
- **Fichas médicas (`MedicalRecord`):** **922** registros (`74` `CONFIRMADO` sin ficha médica creada).

---

## 4. Módulos y Rutas Principales

### Panel Administrativo (Next.js App Router)
- `/` y `/panel`: Dashboard general y resumen por evento (`/api/panel`, `/api/stats`).
- `/nomina`: Nómina de participantes, edición (incluyendo `chosenName`, pasaporte completo, domicilio/coordenadas de domicilio, selector territorial en cascada y cambio de plan de pagos), saldo con signo (`Sobrepago`/`Moroso`/`Adeuda`), búsqueda sin falsos positivos en `rutClean` e importación/exportación (`/api/participants`, `/api/import`, `/api/export`).
- `/finanzas`: Libro financiero de pagos, comprobantes y pestaña **Planes de Pago** (`/api/payments`, `/api/plans`, `/api/receipts/[id]`).
- `/presupuesto`: Presupuesto jerárquico de 3 niveles con descripciones editables, transacciones, rendiciones/anticipos y pestaña **Devoluciones** (`RefundRequest`) (`/api/budget`, `/api/budget/nodes`, `/api/budget/transactions`, `/api/budget/advances`, `/api/budget/refunds`, `/api/budget/refunds/[id]`).
- `/unidades`: Gestión de Unidades, Patrullas, jefes de unidad, adultos responsables, vista en una columna agrupada por grupo con movimiento masivo, movimiento rápido por fila, intercambio entre dos participantes, filtros por tamaño de patrulla (`+10`, `-10`, `≠ 10`), filtro checkbox por unidades, expandir/contraer participantes, participantes sin unidad/patrulla y ordenamiento por rol/apellido (`/api/units`).
- `/salud`, `/ficha-medica` y `/medico/[code]`: Fichas médicas trilingües (`EN / PL / ES`) adaptadas a estándares de urgencias polacas (SOR) y WSJ 2027 (`/api/medical/[id]`, `/api/medical/qr/[code]`, `/api/medical/request-otp`, `/api/medical/verify-otp`, `src/lib/medicalCatalog.ts`, `src/lib/medicalTranslation.ts`). Incluye alergias a medicamentos (NKDA), matriz estructurada de 17 alérgenos WSJ, plan de acción ante crisis, vacunación (Tétanos con alerta automática ≥5/≥10 años, Difteria, KZM, MMR), accesibilidad/movilidad/baños neutros/carpa grande/cuidador, sensibilidad sensorial, pasaporte completo (con imagen/emisión/tipo)/EKUZ, marcación E.164, herencia automática de póliza de seguro y privacidad RODO (`noindex, nofollow`).
- `/seguros`: Seguros de asistencia en viaje y pólizas por evento (`/api/insurance`).
- `/logistica`: Llegadas, salidas y logística de participantes (`/api/logistics`).
- `/kit`: Ítems de kit del evento y tallas por participante (`/api/kit`).
- `/documentos`: Gestión de documentos del evento (`/api/documents`).
- `/crm` y `/crm/reportes-envios`: Bandeja de correos Gmail sincronizados, agrupación por hilos, borrado lógico de hilos con confirmación, reasignación de participante asociado al hilo, tickets/incidencias (incluyendo categoría `TRASPASO_CUPO`, etiquetas verdes en estados resuelto/cerrado, enlaces bidireccionales ficha ↔ ticket ↔ hilo) y envíos masivos (`/api/inbox`, `/api/inbox/bulk`, `/api/incidents`, `/api/webhooks/fillout`, `/api/webhooks/google-forms`).

### Portal y Flujos Públicos
- `/portal` y `/portal/acceso`: Portal del participante (`/api/portal/me`, `/api/portal/config`, `/api/portal/auth/request-otp`, `/api/portal/auth/verify-otp`, `/api/portal/auth/request-link`, `/api/portal/auth/verify`, `/api/portal/auth/switch`, `/api/portal/auth/logout`, `/api/portal/payments`, `/api/portal/medical`, `/api/portal/patrol-medical-pdf`, `/api/portal/kit`, `/api/portal/tickets`, `/api/portal/refund-request`, `/api/portal/devices/register`, `/api/portal/location`, `/api/portal/location/pending`).
- **PWA Instalable y App Nativa (`/mobile`):** El portal incluye `manifest.webmanifest`, íconos/favicon WSJ 2027, Service Worker (`public/sw.js` + Web Push VAPID) y puente WebView hacia la app nativa Expo / React Native (`mobile/`, bundle/package `cl.agsch.participantes`) para Android e iOS con geolocalización on-demand en primer y segundo plano.
- **Geolocalización On-Demand y Mapa (`/nomina`):** Permiso `canGeolocateParticipants` (`SUPER_ADMIN`, `EVENT_ADMIN`, `COORDINATOR`, `MEDICAL_STAFF`). Botón **"Geolocalizar"** en la nómina filtrada (`/api/geolocation/map`, `/api/geolocation/requests`, `/api/geolocation/requests/[id]/escalate`), actualización de `lat`, `lon` y `timestamp` en `Participant` (independientes de `homeLatitude`/`homeLongitude` de domicilio) y visualización con clustering en `GeolocationMapModal` (Google Maps si hay `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, con respaldo automático gratuito en OpenStreetMap + Leaflet + Supercluster).
- `/inscripcion` (acepta `eventCode` y abre selector de evento si se omite), `/inscripcion/[eventCode]`, `/pagos/[eventCode]`, `/eventos/[eventCode]`, `/medico/[code]`.

---

## 5. Cambios Recientes Destacados (Historial Git en `master`)
- `9834752`: **Latitud y longitud de domicilio:** campos `homeLatitude` y `homeLongitude` (`Float?`, separados de `lat`/`lon` de GPS on-demand) en `Participant`, helper `src/lib/homeCoordinates.ts`, DTO `ParticipantDTO`, APIs (`participants`, `participants/[id]`, `portal/me`, `public/register`), exportación Excel, `ParticipantDetailModal` (con enlace a Google Maps) y formularios.
- `7cb2ae9`: **Campos completos de pasaporte:** agregados `passportType`, `passportIssuedAt`, `passportImageUrl` junto a `passportNumber`, `passportExpiresAt` y `passportCountry` en `Participant`, helper `src/lib/passport.ts`, componente `src/components/PassportFields.tsx`, APIs, exportación, formularios, modal de ficha y vista QR `/medico/[code]`.
- **Nuevos Campos Directos + Arquitectura Multi-Evento JSONB (`nuevos campos`):**
  - **Modelo de datos (`prisma/schema.prisma` + Supabase DDL):** Se añadieron **15 campos directos netos nuevos** en `Participant` (`birthCountry`, `birthPlace`, `religion`, `motherFirstName`, `fatherFirstName`, `motherLastName`, `otherScoutGroup`, `requestedRole`, `participationAuthorization`, `acceptedPublishedInfo`, `acceptedPersonalDataUse`, `acceptedCodeOfConduct`, `acceptedTravelRules`, `consentSignatureName`, `gdprAccepted`), reutilizando los **6 campos canónicos de pasaporte** de `7cb2ae9` (`passportType`, `passportNumber`, `passportIssuedAt`, `passportExpiresAt`, `passportCountry`, `passportImageUrl`; columnas duplicadas eliminadas en BD y código), y arquitectura configurable multi-evento con **`Event.customFieldsSchema Json?`** y **`Participant.eventData Json?`** (con índice GIN `Participant_eventData_idx`).
  - **Helpers y Backend:** Nueva librería compartida [`src/lib/eventData.ts`](../src/lib/eventData.ts) (incluye plantilla `WSJ_2027_CUSTOM_FIELDS_SCHEMA` con 24 campos en 3 secciones: apoderado del evento, niveles MCER de 4 idiomas y bloque condicional Schengen/Visa). Actualizados tipos de dominio y endpoints `/api/events`, `/api/events/[id]`, `/api/participants`, `/api/participants/[id]`, `/api/portal/me` (solo campos con `portalEditable !== false`; consentimientos legales, rol solicitado y campos administrativos de visa quedan en solo lectura), `/api/export` (columnas dinámicas + expansión de `language_matrix` a 4 columnas, conservando las 6 columnas canónicas de pasaporte y coordenadas de domicilio) y `/api/webhooks/google-forms` (8 campos de *Inscripción*).
  - **Interfaces:** Nuevo componente [`src/components/EventDataFields.tsx`](../src/components/EventDataFields.tsx) (`EventDataViewer` / `EventDataEditor`), pestaña **"Campos del Evento (JSON)"** en `EventManagerModal`, visualización y edición en `ParticipantDetailModal`, `ParticipantFormModal` y `ParticipantProfileForm` (`/portal`) manteniendo `PassportFields` y coordenadas de domicilio.
  - **Carga de datos en Supabase (`WSJ-2027`, 1.361 registros: 991 activos / 370 retirados):** `Event.customFieldsSchema` configurado con 24 definiciones; **1.361/1.361** filas de *Inscripción* cargadas (`accepted*`, `participationAuthorization`, `requestedRole`, `consentSignatureName`, `9` valores reales de `otherScoutGroup`); **920** participantes emparejados desde *Actualización* (`birthCountry`: `920`, `birthPlace`: `645`, `religion`: `919`, `motherFirstName`: `641`, `fatherFirstName`: `639`, `motherLastName`: `641`, `passportType`: `901`, `passportIssuedAt`: `529`, `passportImageUrl`: `474`, `gdprAccepted`: `920`, `eventData`: `920`, `schengenAuthorization`: `920`, `englishProficiency`: `757`, `frenchProficiency`/`arabicProficiency`/`spanishProficiency`: `301`, `guardian*`: `619`, y `10` registros completos de visa Schengen). `4` respuestas de *Actualización* no coincidieron con ningún registro existente en `WSJ-2027` (omitidas aquí por política sin PII).
  - **Exportación Bulk Polonia ([`scripts/wsj_poland_bulk_export.sql`](../scripts/wsj_poland_bulk_export.sql)):** Actualizado manteniendo las **197 columnas exactas** de `Template-WSJ2026-pax.XLSX` (hoja `"Import Data"`), conectado a los campos directos unificados (`passportType`/`passportIssuedAt`, `gdprAccepted`, `chosenName`, filiación, `birthPlace`/`birthCountry`, `religion`) y `eventData` (4 idiomas MCER, datos de apoderado, `schengenAuthorization` y campos de Visa Information). Verificado en vivo en Supabase: **991 filas activas × 197 columnas**.
- `4e3a256` / `bd9294a`: **Nombre alternativo (`chosenName`):** campo en BD, edición, portal, búsqueda y export; formateo unificado `chosenName / firstName lastName secondLastName` (`src/lib/participantName.ts`) en 37 archivos de interfaz.
- `daf6eb1`: **Cron diario de morosidad y alineación de `dueToDateUSD`:** alineación en rutas de pagos y webhook Fillout, helper idempotente `recalculateAllParticipantsFinancialSync()` en `src/lib/paymentService.ts`, endpoint `@vercel/schedules` en `src/app/api/schedules/recalculate-debt/route.ts` y `vercel.json` (`0 5 * * *` `America/Santiago`).
- `4745a16`: Soporte completo de opciones de género y valores personalizados en ficha.
- `2e6026d` / `4045420` / `1c203cc` / `c8d98c3` / `e9c7b53` / `62c0fbe` / `bbc46b1`: **Evolución completa de `/unidades`:** vista de una sola columna agrupada por grupo, movimiento masivo por grupo, botón rápido para mover por fila, intercambio de patrulla entre dos participantes, filtros por tamaño (`+10`, `-10`, `≠ 10`), filtro checkbox por unidades, interruptor expandir/contraer participantes, visibilidad y filtro de participantes sin unidad/patrulla, ordenamiento por rol y apellido paterno, y consulta SQL de exportación bulk WSJ Polonia.
- `13d7a92`: `/inscripcion` acepta parámetro `eventCode` y abre modal selector de evento automáticamente si no viene especificado.
- `10005db`: Entidades territoriales `ScoutZone`, `ScoutDistrict` y `ScoutGroup` integradas al modelo, APIs y selectores en cascada en formularios.
- `e72b674` / `d210d22`: Estados financieros `Sobrepago` (`overpaymentUSD > 0`), `Moroso` (`debtToDateUSD > 0`) y `Adeuda` (`debtFinalUSD > 0`), visualización de saldo con signo en `/nomina` e interfaz para asignar/cambiar plan de pagos.
- `e3daff1` / `e6ba4cf` / `1669f3b`: Referencias actualizadas a `cmt-agsch.vercel.app`, favicon e íconos PWA generados desde el logo WSJ 2027, y corrección de búsqueda de texto en `/nomina` (evita coincidir el sufijo `K` de `rutClean` en búsquedas no-RUT).
- `7a36663` / `d4a97a2` / `472e497` / `46f1dbf` / `7360adc`: **Mejoras CRM:** categoría de ticket `TRASPASO_CUPO`, botón para reasignar el participante asociado a un hilo de correo, botón de eliminación lógica con confirmación en modal de hilos, etiquetas verdes para tickets en estado final (`Resuelta` / `Cerrada`), y enlaces directos desde ficha de participante hacia ticket e hilo en `/crm`.
- `1ed1e6b`: Habilitación de `/api/webhooks/google-forms` en `PUBLIC_PATH_PREFIXES` (`src/proxy.ts`), configuración de `GOOGLE_FORMS_WEBHOOK_SECRET` en Vercel (`agsch/cmt-daqj`, tipo `sensitive`, `production` y `preview`) y verificación en producción. Todos los Google Forms (`INSCRIPCION` y `DEVOLUCION`) comparten este mismo secreto; Fillout usa aparte `FILLOUT_WEBHOOK_SECRET`.
- `7b3f160` / `78a68e2`: Mejoras en `/crm` para vincular y desvincular hilos de correo con tickets existentes, renombrar el filtro `Pendientes` a `Sin asociar` y agregar el filtro `Sin Ticket`.
- `fff5427`: Ocultamiento de la tarjeta "Inscripción y Cuotas" en la página pública de eventos (`/eventos/[eventCode]`).
- `39afc34`: **Corrección PWA & Web Push:** `/api/portal/config` dinámico (`connection()` + `no-store`), auto-registro de dispositivos `WEB_PWA`, espera activa de Service Worker, permiso Push dentro del gesto de usuario, polling cada 5 s + banner urgente de solicitud de ubicación y `upsert` automático en `/api/portal/location`.
- `95447d3`: **App Móvil Android/iOS (`/mobile`), Respaldo PWA y Geolocalización On-Demand:** campos `lat`, `lon`, `timestamp` en `Participant` y modelos `ParticipantOtpCode`, `ParticipantDevice`, `LocationRequest` y `LocationRequestTarget`.
- **Dossier Médico PDF de Patrulla en Portal (`/portal` y `/api/portal/patrol-medical-pdf`):** Resumen de triage y descarga PDF Unicode ES/PL/EN con QR embebidos (`/medico/[code]`).
- **Ficha Médica WSJ / Estándar SOR Polonia:** Ampliación de `MedicalRecord` y `Participant`, traductor clínico con principios activos INN (`src/lib/medicalTranslation.ts`), catálogo clínico (`src/lib/medicalCatalog.ts`) y sincronización base de fichas desde la planilla oficial.
- Hitos anteriores destacados: `84708ab` (`RefundRequest` en `/presupuesto`), `3df410f`/`47ce013`/`6311d95` (vista dividida 25/75 CRM), `5454e0f` (`withdrawnAt`), `7b3e0d5` (rollback supervisor/escalamiento), `1fe059e` (webhook Google Forms), `7125c89` (hilos de correo), `0dc1a6f` (categoría `SEGURO`), `43861b4` (cuerpo de emails y sync incremental), `ed78f32` (edición usuarios), `5d72f17` (herencia automática en hilos), `c78c1c4`/`80bdb48` (mantenedor `/unidades`), `87c2613` (cambio directo estado/categoría tickets).

### 5.1 Correcciones y Cargas de Datos Ejecutadas en Producción (Dic 2026 — sin PII)
> Los respaldos previos de cada operación masiva se conservaron en el directorio `scratch/` de la sesión de trabajo (fuera del repositorio Git).

- **Alineación financiera y recálculo de morosidad (`daf6eb1`):** Ejecutado `recalculateAllParticipantsFinancialSync()` sobre `991` participantes no-`RETIRADO`, actualizando **`598`** registros (`debtToDateUSD`: `582`, `dueToDateUSD`: `30`, `financialStatusSheet`: `8` `Adeuda` → `Moroso`).
- **Tildes en nombres y apellidos (`Participant`):** Corregidos directamente **`383`** participantes con tildes españolas inequívocas (`50` tokens de nombre / `198` ocurrencias; `94` tokens de apellido / `265` ocurrencias). *Respaldo:* `tilde_corrections_backup.json`. *(Casos ambiguos, posibles typos, capitalización y apellidos duplicados quedaron pendientes de confirmación.)*
- **Corrección de correos terminados en `.con` → `.com`:** Corregidos **`7`** registros (`3` `Participant.email`, `1` `Participant.guardianEmail`, `2` `MedicalRecord.emergencyContactEmail`, `1` `RefundRequest.requesterEmail`). Verificado **`0`** correos `.con` restantes en todas las tablas revisadas (`Participant`, `MedicalRecord`, `RefundRequest`, `Event`, `User`, `EmailAccount`, `CashAdvance`, `EventInsurancePolicy`, `EmailMessage`).
- **Importación de datos de pasaporte desde planilla *Actualización* (`1p4S6wMxgqlNoQChesoJmkHuu3_KKzmiD9l5wbIOz28w`):** Procesadas `950` filas (`26` RUTs duplicados fusionados cronológicamente preservando URLs de imagen no vacías); **`901`** participantes coincidentes actualizados en BD (`passportType`: `901`, `passportIssuedAt`: `527`, `passportImageUrl`: `474`, `passportNumber`: `8`). Anomalías detectadas en planilla: `4` RUTs sin coincidencia en BD, `16` filas con tipo placeholder + `2` sin pasaporte (`"No lo tiene"` / `"En tramite"`), y `2` fechas invertidas/sospechosas (una omitida al importar y la otra corregida tras auditar la imagen). *Respaldo:* `passport_import_backup.json`.
- **Verificación de las 474 imágenes de pasaporte (MRZ ICAO TD3 + OCR + revisión visual) y correcciones aplicadas:** Descargadas temporalmente desde Google Drive (`474/474` OK: `447` JPEG, `14` PNG, `12` HEIC, `1` PDF; `0` errores, `0` ilegibles; temporales eliminados al finalizar por PII). Resultado: `48` participantes con hallazgos confirmados visualmente (`278` coincidencias exactas automatizadas, `18` falsos positivos de OCR descartados, `0` cruces de titularidad; nota técnica: el pasaporte ordinario chileno 2025–2026 imprime `TIPO: PP` / `PPCHL`). **Aplicadas en una transacción atómica sobre `37` participantes únicos** (`0` discrepancias post-update, `0` fechas invertidas):
  - `passportNumber`: **`12`** (`7` correcciones de dígito/letra/longitud + `1` espacio eliminado + `4` `NULL` completados).
  - `passportExpiresAt`: **`20`** (`16` correcciones de año/mes/día + `4` `NULL` completados).
  - `passportIssuedAt`: **`14`** (`11` correcciones de año/mes/día + `3` `NULL` completados).
  - `passportType`: **`2`** (`Oficial` → `Ordinario`).
  - `passportCountry`: **`1`** (`NULL` → `Chile`).
  - *Respaldo:* `passport_ocr_corrections_backup.json`.
- **Actualización de domicilios y coordenadas desde planilla *Inscripción* (`1BxWV1T6p3wMM_3m1MmugavJruP29UTsblEhOaCCEt4k`, hoja `Respuestas de formulario 1`):** Procesadas `1.361` filas (`370` vacías omitidas); **`991 / 991` participantes `CONFIRMADO`** actualizados (`0` duplicados, `0` sin coincidencia, `0` coordenadas inválidas; `1` domicilio válido en el extranjero). Campos: `address` (`734` modificadas con *Dirección Normalizada*), `commune` (`991` con *Comuna Normalizada*), `homeLatitude` y `homeLongitude` (`991` pobladas convirtiendo coma decimal a punto). GPS on-demand (`Participant.lat` / `Participant.lon`) **intacto** (`1` registro). *Respaldo:* `home_address_update_backup.json`.
- **Estructura territorial (`ScoutZone` / `ScoutDistrict` / `ScoutGroup`):** Pobladas `28` zonas, `107` distritos y `650` grupos desde planilla oficial (`1uCf-Skr-gOvnajRIoqsPlplCIAvDapJpCspRKWfSKqQ`).
- **Ajustes previos puntuales:** Reclasificación de tickets CRM de traspaso/cesión de cupo a `TRASPASO_CUPO`, incorporación manual de participante faltante desde planilla individual y ajuste de pagos en `0` sobre un registro específico, además de sincronización de comprobantes Fillout pendientes.

---

## 6. Tareas Pendientes y Actualizaciones de Datos No Realizadas

### 6.1 Configuración Institucional Pendiente en `WSJ-2027` (Prioridad Alta)
- **Teléfono CMT Chile 24/7 (`Event.contactPhone`):** Actualmente en `null` en `WSJ-2027`. Cargar el número oficial 24/7 del contingente en `/eventos` para que se muestre con marcación internacional `tel:` en `/medico/[code]` y en la portada del Dossier PDF de Patrulla.
- **Póliza Colectiva de Seguro de Viaje (`EventInsurancePolicy`):** Actualmente hay `0` pólizas activas para `WSJ-2027`. Cargar la póliza colectiva en `/seguros` (aseguradora, N° de póliza, teléfono de asistencia 24/7) para que se herede automáticamente en todas las fichas QR y PDFs de patrulla.

### 6.2 Actualizaciones de Datos Médicos y Pasaportes Pendientes (`WSJ-2027` — 991 participantes activos)
La carga desde la planilla oficial de Google Sheets (`Registro Actualización Contingente Chile - WSJ 2027`) sincronizó 922 fichas base, pero quedan pendientes datos que no existían en dicha planilla o que requieren confirmación directa de las familias en `/portal` / `/ficha-medica`:
- **Participantes sin ficha médica creada:** `74` participantes `CONFIRMADO` aún no tienen registro en `MedicalRecord`.
- **Consentimiento de atención de emergencia sin firma:** `916`+ fichas en estado `PENDIENTE` sin firma electrónica (`emergencyTreatmentConsent = false`), requieren revisión y firma en `/portal`.
- **Peso corporal (`weightKg`):** mayoría de fichas sin peso registrado (campo crítico para dosificación pediátrica y urgencias en Polonia).
- **Alergias a medicamentos vs. NKDA:** mayoría sin declaración explícita de alergias farmacológicas (`hasDrugAllergies`) ni confirmación de `NKDA` (`noKnownDrugAllergies`).
- **Plan de acción ante crisis (`emergencyActionPlanES`):** `30` participantes con alergia severa registrada aún sin plan de acción redactado.
- **Vacunación Polonia (Tétanos, KZM, MMR):** fichas sin estado registrado de **KZM** ni **MMR**; además `595` participantes figuran como no vacunados contra tétanos o con última dosis de ≥10 años al 2027.
- **Verificación de grupo sanguíneo por laboratorio:** mayoría solo declarados (`bloodTypeVerifiedLab = false`).
- **Pasaporte (`passportNumber`):** **`462`** participantes `CONFIRMADO` aún no tienen número de pasaporte registrado.
- **Seguimiento por verificación de imágenes de pasaporte (Dic 2026):**
  - **`10` participantes `CONFIRMADO`** subieron **Cédula de Identidad** en lugar de pasaporte (`8` sin datos de pasaporte en BD + `2` con datos de pasaporte cargados pero imagen incorrecta). Solicitar carga de imagen del pasaporte real.
  - **`2` alertas críticas de vencimiento** (< 6 meses post-WSJ 2027: uno vence en agosto de 2027 —fechas reales ya corregidas en BD— y otro en noviembre de 2027). Gestionar renovación.
  - **`1` imagen de pasaporte** con sticker decorativo sobre la página (datos coinciden; conviene pedir copia limpia).
  - **`4` RUTs** de la planilla *Actualización* sin coincidencia en BD y **`2` filas placeholder** (`"No lo tiene"` / `"En tramite"`).

### 6.3 Limpieza y Normalización de Datos Detectada en BD (No Ejecutada)
- **Nombres/apellidos ambiguos pendientes de confirmación:** los `383` casos de tildes inequívocas ya fueron corregidos; quedan pendientes de decisión del usuario los casos de posibles typos, capitalización, nombres inusuales y **apellidos duplicados** en `firstName`.
- **Roles `IST` mal etiquetados como `Responsable de Patrulla` — CORREGIDO:** Actualmente hay **`0`** participantes activos con `unit = 'IST'` y `contingentRole = 'Responsable de Patrulla'` (antes `7`). Siguen coexistiendo dos etiquetas para APL (`86` como `'Responsable de Patrulla'` y `2` como `'RESPONSABLE'`).
- **Patrullas sin adulto responsable y sobrecupo `11D` — CORREGIDO:** Las **`76` patrullas activas** (`01A`–`19D`) tienen ahora al menos 1 APL (`66` con `1` APL, `10` con `2` APL, **`0` sin responsable**; sobrecupo `11D` resuelto, solo resta `08D` con `11/10`).
- **Consolidaciones de grupos ya reflejadas en BD:** *Kitshi-Manetou* (`03C`), *Pedro De Valdivia* (`03B`), *Repudauken* (`16C`/`16D`), *Santa Ines* (`15B`/`15D`) y asignación de *Equipo Zona De Los Rios* en `15D` (pendiente solo etiqueta `territorium: 'NAC' → 'EX SUR'`).
- **Flag booleano `isPatrolLeaderAdult` y `isUnitLeader` desalineados (parcial):** `20` APL activos tienen `isPatrolLeaderAdult = true` (restan `68` por alinear) y `18` de `19` unidades aún no tienen `isUnitLeader = true`. Normalizar ambos flags en `/unidades`.
- **RUTs con dígito verificador inválido (Módulo 11):** `3` participantes en BD (`1` `CONFIRMADO` activo y `2` `RETIRADO`).
- **Usuario `USER` sin membresía de evento:** `1` cuenta con `role = 'USER'` y `0` registros en `EventMembership`.

### 6.4 Mejoras Técnicas y Funcionales Pendientes
- **Corregir bug de `MedicalRecord.completionStatus` en módulo de PDF de Patrulla (Prioridad 1):** La BD y toda la app almacenan `'PENDING'`, `'COMPLETED'` y `'VERIFIED'`, pero `src/lib/patrolMedical.ts`, `src/lib/patrolMedicalPdf.ts` y `src/components/portal/PortalPatrolMedicalCard.tsx` comparan contra `'COMPLETA'`. Reemplazar por un helper compartido `isMedicalCompleted(status)` (`COMPLETED` | `VERIFIED`).
- **Limpiar warnings de ESLint preexistentes:** Eliminar las variables sin usar `_ip` y `_rut` en `src/app/api/medical/[id]/route.ts` (línea 158).
- **Dossier PDF por Unidad (opcional):** Evaluar si los **Jefes de Unidad (`isUnitLeader`)** deben poder descargar un PDF consolidado de las patrullas de su unidad desde `/portal`.
- **Campaña de completado de fichas desde `/crm`:** Enviar recordatorio masivo a apoderados/participantes con enlace a `/portal` para firmar consentimiento médico, completar peso, pasaporte, alergias a fármacos/NKDA y revisar refuerzo de tétanos.
- **Revisión médica del glosario INN/PL:** Validar con el equipo médico nuevos medicamentos de texto libre para ampliar `CLINICAL_DICTIONARY` en `src/lib/medicalTranslation.ts`.

### 6.5 Datos Incompletos en Finanzas, Devoluciones, CRM, Retiros y Módulos (`WSJ-2027` — 1.361 participantes)
- **Fechas históricas de Baja (`Participant.withdrawnAt`) — retirados históricos sin fecha:** la columna `withdrawnAt` quedó agregada y sincronizada en Supabase (`5454e0f`) con autocompletado para bajas futuras, pendiente backfill histórico desde planilla oficial.
- **Fecha histórica de Inscripción (`Participant.createdAt`):** sincronizada desde la planilla oficial de marcas temporales.
- **Planes de Pago (`PaymentPlan`) y `targetFeeUSD`:** revisar los casos `CONFIRMADO` sin plan/`feeType` o con `targetFeeUSD !== PaymentPlan.totalAmount`.
- **Conciliación de Retirados y Solicitudes de Devolución (`RefundRequest`):** auditar `requestedAmount = 0` en solicitudes importadas, solicitudes correspondientes a participantes aún `CONFIRMADO`, duplicados y retirados con saldo positivo sin solicitud.
- **Pagos históricos (`Payment` — 6.345 registros):** revisar envíos multipersona previos de Fillout no registrados vía webhook y verificar comprobantes `APPROVED` históricos.
- **Correos e Incidencias (`EmailMessage` / `Incident`):** alinear los `36` cruces de `participantId` entre correos y tickets (`notifications@fillout.com` y correos familiares compartidos), resincronizar correos que solo tienen `snippet` y gestionar tickets abiertos / sin participante.
- **Kit (`EventKitItem` / `ParticipantKitSize`):** limpiar talla `"37"` en `POLERA`, revisar selecciones en `RETIRADO` y regularizar activos con `uniformSize` legacy pero sin filas en `ParticipantKitSize`.
- **Unidades, Patrullas y Módulos sin carga:** `0` registros en `EventUnit` / `EventPatrol` (las asignaciones viven en `Participant.unitName` / `patrolName`: `19` unidades, `76` patrullas activas, `751` participantes [`665` PAX + `86` APL], `0` patrullas sin responsable y `1` sobrecupo pendiente en `08D`: `11/10`), `0` en `EventInsurancePolicy` / `ParticipantInsurance` (`/seguros`), `0` en `ParticipantLogistics` (`/logistica`).

### 6.6 Tareas Operativas, Formularios e Infraestructura Pendientes
- **Backfill de `withdrawnAt`:** cargar fechas históricas de baja vía Excel (`Fecha Baja (AAAA-MM-DD)`) o script.
- **Validar brechas restantes entre `/inscripcion` y el Google Form oficial:** ya se integraron selector territorial en cascada (`10005db`), `eventCode` + modal selector (`13d7a92`), pasaporte completo (`7cb2ae9`) y coordenadas de domicilio (`9834752`). Revisar campos opcionales restantes del formulario PDF de inscripción si se requiere paridad 100%.
- **Tesorería — Conciliar `RefundRequest` y diferencias de cuota.**
- **CRM — Corregir cruces `EmailMessage` ↔ `Incident` y atender tickets abiertos.**
- **Activar Webhook en subformulario Fillout (`nmU7huGUkvus`):** el formulario principal (`1qPV7xVVsjus`) ya está conectado y validado contra Vercel; falta activar el webhook en el subformulario multipersona y registrar envíos previos.
- **Activar Google Apps Script en los Google Forms reales:** pegar y activar el trigger `onFormSubmit` (`scripts/google_forms_webhook.gs`) en cada planilla de respuestas (Inscripción y Devoluciones) usando `GOOGLE_FORMS_WEBHOOK_SECRET`.
- **Poblar Unidades y Patrullas en `/unidades` (`EventUnit`/`EventPatrol`)** y normalizar `isPatrolLeaderAdult` / `isUnitLeader`.
- **Cargar Seguros (`/seguros`) y Logística (`/logistica`),** limpiar talla `"37"` en `POLERA`, corregir RUT inválido activo y asignar/eliminar cuenta `USER` sin membresía.
- **Infraestructura (opcional — migración desde Vercel a VPS):** considerar VPS con Node 22 + Docker/Coolify o PM2 + Nginx/Caddy (no viable en hosting compartido PHP/MariaDB sin reescritura).

### 6.7 App Móvil Nativa, PWA y Geolocalización Pendientes
- **Verificación en dispositivo real de la PWA (`39afc34`):** Recargar la PWA instalada en `/portal`, tocar **"Activar Push"** y **"Enviar Ubicación Ahora"** y confirmar respuesta en `/nomina` → **Geolocalizar**.
- **Compilar App Nativa Android e iOS (`mobile/`):** Seguir [`mobile/README.md`](../mobile/README.md) usando **EAS Build** (`cl.agsch.participantes`).
- **Google Maps OSFL (opcional):** El mapa funciona a **\$0** con OpenStreetMap + Leaflet (`supercluster`). Si se desea cambiar a Google Maps, configurar `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` en Vercel (y opcionalmente `EXPO_ACCESS_TOKEN`).

### 6.8 Resumen de Integridad Verificada
- **Integridad referencial y multi-evento:** `0` registros huérfanos y `0` cruces entre eventos (`WSJ-2027`, `PAXTU-2026`, `MOOT-2029`).
- **Finanzas y morosidad (28-12-2026):** `dueToDateUSD` alineado en todas las rutas, cron diario `05:00` `America/Santiago` desplegado y recálculo masivo ejecutado (`Total Pagado: 887`, `BAJA: 369`, `Moroso: 71`, `Sobrepago: 34`, `Adeuda: 0`).
- **Correos `.con`:** `0` restantes en todas las tablas verificadas.
- **Domicilios y coordenadas (28-12-2026):** `991 / 991` `CONFIRMADO` con `address`, `commune`, `homeLatitude` y `homeLongitude` poblados; GPS on-demand (`lat`/`lon`) preservado intacto (`1` registro).
- **Pasaportes verificados (28-12-2026):** `474 / 474` imágenes revisadas; `37` participantes corregidos atómicamente (`0` errores post-update, `0` fechas invertidas).

### 6.9 Propuesta de Reorganización de Patrullas y Unidades (`reorganiza` — Corte 28-12-2026, Pendiente de Aplicar)
- **Skill creada:** `reorganiza` (para ejecutar auditorías y propuestas recurrentes sin modificar la BD).
- **Planilla de propuesta (5 pestañas):** [Propuesta Reordenamiento WSJ 2027 — Corte 28-12-2026](https://docs.google.com/spreadsheets/d/1HFkidttW5rwURpg_cAr-OM4kca4PSd64Lo5k-xBB-Kk/edit) (`Resumen`, `Movimientos Propuestos`, `Estado por Patrulla`, `Pendientes y Sin Tocar` y `Confirmados (Resultado)` con los `991` registros `CONFIRMADO`).
- **Resumen de la propuesta (NO aplicada en BD):** `19` acciones físicas (`15` reubicaciones: `6` cambio de unidad / `9` solo patrulla + `4` nuevas asignaciones de `CHL00` de *Universidad Austral De Chile*) y `3` correcciones solo de etiqueta `territorium = 'NAC'` (`1` en `15D` con alertas de accesibilidad que NO se mueve físicamente, `1` en `07D`, `1` en `08D`).
- **Restricciones cumplidas:** `0` patrullas >10 (resuelve `08D`), `0` APL/IST/CMT movidos, `0` PAX con alertas médicas/accesibilidad movidos, `0` hermanos separados, `0` PAX activos en `NAC` o sin patrulla (excluyendo `2` `BAJA`). Quedan documentados aparte `2` APL en `unit = 'CAMBIO'`, `10` `IST/CMT` en `NAC` y `1` diferencia de texto de zona en *Mallinckrodt* `13B` (`De Los Lagos` vs. `Reloncavi`).
- **Mejora de cohesión:** pares mismo distrito `2.099/5.467 → 2.116/5.498` (patrulla/unidad), pares misma zona `2.205/6.382 → 2.222/6.416`, patrullas extra `9 → 7`, PAX aislados `10 → 7`.

---

## 7. Reglas de Trabajo del Proyecto
- Revisar siempre `AGENTS.md` (reglas de Next.js `16.4.6` en `node_modules/next/dist/docs/`).
- Verificar siempre con `npm run lint` y `npx tsc --noEmit` antes de hacer `git push origin master`.
- No commitear archivos `.env*`, credenciales ni datos personales (PII: nombres/RUTs/correos/pasaportes/direcciones) en la documentación del repositorio público.
