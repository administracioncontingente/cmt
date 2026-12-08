# Contexto del Proyecto — Gestión de Contingente (AGSCH / CMT)

Documento de traspaso y referencia técnica para continuar el desarrollo desde cualquier máquina o Remote Project de Antigravity.

---

## 1. Infraestructura y Despliegue (No duplicar)
- **Repositorio GitHub:** `administracioncontingente/cmt` (rama principal: `master`).
- **Hosting / Deploy:** Vercel (`agsch/cmt-daqj`), con auto-deploy desde `master`.
- **Base de datos:** PostgreSQL en Supabase (esquema gestionado con Prisma 6.4.1).
- **Variables de entorno:** `.env` y `.env.local` están ignorados por Git (`.gitignore`). En un nuevo entorno remoto que necesite acceso a BD o APIs externas, copiar las variables desde **Vercel (`agsch/cmt-daqj` → Settings → Environment Variables)** o desde el `.env` local. `GOOGLE_FORMS_WEBHOOK_SECRET` y `FILLOUT_WEBHOOK_SECRET` ya están configurados en Vercel (`agsch/cmt-daqj`) como variables tipo `sensitive` en `production` y `preview`.

---

## 2. Stack Técnico
- **Framework:** Next.js `16.4.6` (App Router) + React `19.3.0` + TypeScript `5`.
- **Estilos:** Tailwind CSS `4.3.3` + `lucide-react`.
- **ORM / BD:** Prisma `^6.4.1` (`@prisma/client`) sobre PostgreSQL (`pg`).
- **Autenticación:** JWT con `jose` y hashes con `bcryptjs` (sesión admin + portal de participantes mediante magic links, OTP por correo de 6 dígitos, tokens de dispositivo de 90 días y OTP médico).
- **Mapas, Push y App Móvil:** `@googlemaps/js-api-loader` + `@googlemaps/markerclusterer`, respaldo gratuito `leaflet` + `supercluster` (OpenStreetMap), `web-push` (VAPID) y app nativa Expo SDK 52 / React Native en `mobile/`.
- **Utilidades:** `xlsx` (importación/exportación Excel), `qrcode`, `pdf-lib` + `@pdf-lib/fontkit` (generación de PDFs Unicode con fuentes `LiberationSans` en `src/assets/fonts/`).
- **Comandos clave:**
  - `npm run lint` (`eslint`)
  - `npx tsc --noEmit`
  - `npm run build` (`prisma generate && next build`)
  - `npx prisma db push` (para sincronizar cambios de `prisma/schema.prisma` con Supabase)
  - `node scripts/verify_geolocation.mjs` (suite de verificación de geolocalización, permisos y tokens)

---

## 3. Eventos y Estado Actual de Datos en Supabase
Eventos registrados en BD:
- `WSJ-2027` — 26° World Scout Jamboree • Polonia 2027 (evento principal activo)
- `PAXTU-2026` — Campamento Nacional Paxtu • Chile 2026
- `MOOT-2029` — 17° World Scout Moot • Portugal 2029

**Planes de pago (`PaymentPlan` + `InstallmentSchedule`) para `WSJ-2027`:**
- Cargados con el calendario oficial actualizado: **65 planes** (`A` a `P`, `J` y `X1` por categoría `PARTICIPANTE` → `JOVEN`, `RESPONSABLE` → `DIRIGENTE`, `IST`, `CMT`) y **379 cuotas** en USD.
- **1.355 participantes** con `feeType` definido están vinculados a su plan correspondiente (`5` participantes con `feeType = null` tienen cuota `0` / `BAJA`).

---

## 4. Módulos y Rutas Principales

### Panel Administrativo (Next.js App Router)
- `/` y `/panel`: Dashboard general y resumen por evento (`/api/panel`, `/api/stats`).
- `/nomina`: Nómina de participantes, edición, importación/exportación (`/api/participants`, `/api/import`, `/api/export`).
- `/finanzas`: Libro financiero de pagos, comprobantes y pestaña **Planes de Pago** (`/api/payments`, `/api/plans`, `/api/receipts/[id]`).
- `/presupuesto`: Presupuesto jerárquico de 3 niveles con descripciones editables, transacciones, rendiciones/anticipos y pestaña **Devoluciones** (`RefundRequest`) (`/api/budget`, `/api/budget/nodes`, `/api/budget/transactions`, `/api/budget/advances`, `/api/budget/refunds`, `/api/budget/refunds/[id]`).
- `/unidades`: Gestión de Unidades, Patrullas, jefes de unidad, adultos responsables y asignación de miembros (`/api/units`).
- `/salud`, `/ficha-medica` y `/medico/[code]`: Fichas médicas trilingües (`EN / PL / ES`) adaptadas a estándares de urgencias polacas (SOR) y WSJ 2027 (`/api/medical/[id]`, `/api/medical/qr/[code]`, `/api/medical/request-otp`, `/api/medical/verify-otp`, `src/lib/medicalCatalog.ts`, `src/lib/medicalTranslation.ts`). Incluye alergias a medicamentos (NKDA), matriz estructurada de 17 alérgenos WSJ, plan de acción ante crisis, vacunación (Tétanos con alerta automática ≥5/≥10 años, Difteria, KZM, MMR), accesibilidad/movilidad/baños neutros/carpa grande/cuidador, sensibilidad sensorial, pasaporte/EKUZ, marcación E.164, herencia automática de póliza de seguro y privacidad RODO (`noindex, nofollow`).
- `/seguros`: Seguros de asistencia en viaje y pólizas por evento (`/api/insurance`).
- `/logistica`: Llegadas, salidas y logística de participantes (`/api/logistics`).
- `/kit`: Ítems de kit del evento y tallas por participante (`/api/kit`).
- `/documentos`: Gestión de documentos del evento (`/api/documents`).
- `/crm` y `/crm/reportes-envios`: Bandeja de correos Gmail sincronizados, agrupación por hilos, tickets/incidencias y envíos masivos (`/api/inbox`, `/api/inbox/bulk`, `/api/incidents`, `/api/webhooks/fillout`, `/api/webhooks/google-forms`).

### Portal y Flujos Públicos
- `/portal` y `/portal/acceso`: Portal del participante (`/api/portal/me`, `/api/portal/config`, `/api/portal/auth/request-otp`, `/api/portal/auth/verify-otp`, `/api/portal/auth/request-link`, `/api/portal/auth/verify`, `/api/portal/auth/switch`, `/api/portal/auth/logout`, `/api/portal/payments`, `/api/portal/medical`, `/api/portal/patrol-medical-pdf`, `/api/portal/kit`, `/api/portal/tickets`, `/api/portal/refund-request`, `/api/portal/devices/register`, `/api/portal/location`, `/api/portal/location/pending`).
- **PWA Instalable y App Nativa (`/mobile`):** El portal incluye `manifest.webmanifest`, Service Worker (`public/sw.js` + Web Push VAPID) y puente WebView hacia la app nativa Expo / React Native (`mobile/`, bundle/package `cl.agsch.participantes`) para Android e iOS con geolocalización on-demand en primer y segundo plano.
- **Geolocalización On-Demand y Mapa (`/nomina`):** Permiso `canGeolocateParticipants` (`SUPER_ADMIN`, `EVENT_ADMIN`, `COORDINATOR`, `MEDICAL_STAFF`). Botón **"Geolocalizar"** en la nómina filtrada (`/api/geolocation/map`, `/api/geolocation/requests`, `/api/geolocation/requests/[id]/escalate`), actualización de `lat`, `lon` y `timestamp` en `Participant` y visualización con clustering en `GeolocationMapModal` (Google Maps si hay `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, con respaldo automático gratuito en OpenStreetMap + Leaflet + Supercluster).
- `/inscripcion/[eventCode]`, `/pagos/[eventCode]`, `/eventos/[eventCode]`, `/medico/[code]`.

---

## 5. Cambios Recientes Destacados (Historial Git en `master`)
- `1ed1e6b`: Habilitación de `/api/webhooks/google-forms` en `PUBLIC_PATH_PREFIXES` (`src/proxy.ts`), configuración de `GOOGLE_FORMS_WEBHOOK_SECRET` en Vercel (`agsch/cmt-daqj`, tipo `sensitive`, `production` y `preview`) y verificación en producción (`HTTP 401` con secreto inválido, `HTTP 400` con secreto válido y cuerpo `[]` sin escritura en BD). Todos los Google Forms (`INSCRIPCION` y `DEVOLUCION`) comparten este mismo `GOOGLE_FORMS_WEBHOOK_SECRET` (diferenciándose por `FORM_TYPE` y `EVENT_CODE` en `scripts/google_forms_webhook.gs`); Fillout usa aparte `FILLOUT_WEBHOOK_SECRET`.
- `7b3f160` / `78a68e2`: Mejoras en `/crm` para vincular y desvincular hilos de correo con tickets existentes, renombrar el filtro `Pendientes` a `Sin asociar` y agregar el filtro `Sin Ticket`.
- `fff5427`: Ocultamiento de la tarjeta "Inscripción y Cuotas" en la página pública de eventos (`/eventos/[eventCode]`).
- `39afc34`: **Corrección PWA & Web Push:** `/api/portal/config` dinámico (`connection()` + `no-store`), auto-registro automático de dispositivos `WEB_PWA` al iniciar sesión en `/portal`, espera activa de Service Worker (`waitForActiveServiceWorker`), solicitud de permiso Push dentro del gesto de usuario (**Activar Push**), polling cada 5 s + banner urgente de solicitud de ubicación y `upsert` automático en `/api/portal/location`.
- `95447d3`: **App Móvil Android/iOS (`/mobile`), Respaldo PWA y Geolocalización On-Demand:** Incorporación de campos `lat`, `lon`, `timestamp` en `Participant` y modelos `ParticipantOtpCode`, `ParticipantDevice`, `LocationRequest` y `LocationRequestTarget` (ya aplicados en Supabase con `npx prisma db push`). Acceso del portal ampliado con OTP de 6 dígitos (sesión 30 días + tokens de dispositivo de 90 días), app Expo (`cl.agsch.participantes`) con WebView + GPS/Push en segundo plano, respaldo PWA + Web Push VAPID (llaves cargadas en Vercel) y modal de mapa en `/nomina` (Google Maps con respaldo automático gratuito OpenStreetMap/Leaflet).
- **Dossier Médico PDF de Patrulla en Portal (`/portal` y `/api/portal/patrol-medical-pdf`):** Los Adultos Responsables de Patrulla activos pueden consultar el resumen de triage de su patrulla y descargar un PDF (`pdf-lib` + `@pdf-lib/fontkit` con fuentes Unicode `LiberationSans` en `src/assets/fonts/` para soporte completo ES/PL/EN) con portada de triage, fichas clínicas individuales y códigos QR embebidos (`/medico/[code]`), con autorización estricta por patrulla activa (`src/lib/patrolMedical.ts`, `src/lib/patrolMedicalPdf.ts`, `src/components/portal/PortalPatrolMedicalCard.tsx`).
- **Ficha Médica WSJ / Estándar SOR Polonia:** Ampliación de `MedicalRecord` y `Participant` (pasaporte, nivel de inglés, alergias a medicamentos/NKDA, matriz de 17 alérgenos WSJ, plan de acción ante crisis, tétanos/difteria/KZM/MMR, energía/CPAP, movilidad, discapacidad, baños neutros, carpa grande, cuidador, sensibilidad sensorial), mejoras al traductor clínico con principios activos INN (`src/lib/medicalTranslation.ts`), catálogo clínico (`src/lib/medicalCatalog.ts`), herencia de seguro en `/api/medical/qr/[code]`, marcación E.164, notación polaca `0+/0-`, RODO `noindex` y sincronización de 921 fichas desde la planilla oficial.
- `84708ab`: Módulo de Solicitudes de Devolución (`RefundRequest`) en `/presupuesto` con flujo de aprobación y auditoría.
- `3df410f` / `47ce013`: Vista dividida 25/75 de incidencias CRM con scroll independiente y enlaces directos entre hilos de correo, participantes y tickets (`6311d95`).
- `5454e0f`: Seguimiento de fecha de retiro/baja (`withdrawnAt`) en participantes.
- `7b3e0d5`: Rollback limpio de supervisor/escalamiento en tickets (no requerido en producción).
- `1fe059e`: Webhook para Google Forms de inscripción y solicitudes de devolución (`/api/webhooks/google-forms`).
- `7125c89`: Agrupación de correos por hilo de conversación en el CRM.
- `0dc1a6f`: Categoría de ticket `SEGURO`.
- `43861b4`: Almacenamiento del cuerpo de emails (`bodyText`/`bodyHtml`) en BD y sincronización incremental usando `lastSyncedAt`.
- `ed78f32`: Edición completa de usuarios del sistema (nombre, email, rol, cargo, contraseña).
- `5d72f17`: Herencia automática de asociación a participante y ticket en nuevos correos de un mismo hilo.
- `c78c1c4` / `80bdb48`: Mantenedor completo de Unidades, Patrullas, responsables y asignación de miembros en `/unidades`.
- `87c2613`: Cambio directo de estado y categoría en el detalle de tickets del CRM.

---

## 6. Tareas Pendientes y Actualizaciones de Datos No Realizadas

### 6.1 Configuración Institucional Pendiente en `WSJ-2027` (Prioridad Alta)
- **Teléfono CMT Chile 24/7 (`Event.contactPhone`):** Actualmente en `null` en `WSJ-2027`. Cargar el número oficial 24/7 del contingente en `/eventos` para que se muestre con marcación internacional `tel:` en `/medico/[code]` y en la portada del Dossier PDF de Patrulla.
- **Póliza Colectiva de Seguro de Viaje (`EventInsurancePolicy`):** Actualmente hay `0` pólizas activas para `WSJ-2027`. Cargar la póliza colectiva en `/seguros` (aseguradora, N° de póliza, teléfono de asistencia 24/7) para que se herede automáticamente en todas las fichas QR y PDFs de patrulla.

### 6.2 Actualizaciones de Datos Médicos Pendientes (`WSJ-2027` — 989 participantes activos)
La carga desde la planilla oficial de Google Sheets (`Registro Actualización Contingente Chile - WSJ 2027`) sincronizó 921 fichas base (`917` en participantes activos actuales), pero quedaron pendientes datos que no existían en dicha planilla o que requieren confirmación directa de las familias en `/portal` / `/ficha-medica`:
- **Participantes sin ficha médica creada:** `72` participantes activos aún no tienen registro en `MedicalRecord` (no figuraban en las respuestas de Google Sheets).
- **Consentimiento de atención de emergencia sin firma:** `916` de `917` fichas están en estado `PENDIENTE` sin firma electrónica (`emergencyTreatmentConsent = false`), ya que solo traen datos importados de la planilla (requieren revisión y firma de apoderado/participante en `/portal`).
- **Peso corporal (`weightKg`):** `916` fichas sin peso registrado (campo crítico para dosificación pediátrica y urgencias en Polonia).
- **Alergias a medicamentos vs. NKDA:** `912` fichas sin declaración explícita de alergias farmacológicas (`hasDrugAllergies`) ni confirmación de `NKDA` (`noKnownDrugAllergies`).
- **Plan de acción ante crisis (`emergencyActionPlanES`):** `30` participantes con alergia severa registrada aún no cuentan con plan de acción de emergencia redactado (ni confirmación de porte de EpiPen en todos los casos).
- **Vacunación Polonia (Tétanos, KZM, MMR):** `917` fichas sin estado registrado de **KZM** (encefalitis por garrapatas) ni **MMR** (tres vírica); además `595` participantes figuran como no vacunados contra tétanos o con última dosis de ≥10 años al 2027 (requieren campaña de refuerzo antitetánico previo al viaje).
- **Verificación de grupo sanguíneo por laboratorio:** `916` registros tienen grupo sanguíneo solo declarado (`bloodTypeVerifiedLab = false`).
- **Pasaporte (`passportNumber`):** `464` participantes activos aún no tienen número de pasaporte registrado.

### 6.3 Limpieza y Normalización de Datos Detectada en BD (No Ejecutada)
- **Roles `IST` mal etiquetados como `Responsable de Patrulla`:** `7` participantes activos asignados a `unitName = 'IST'` y `patrolName = 'N/A'` tienen `contingentRole = 'Responsable de Patrulla'` (corregir su rol a `IST` en `/nomina`; por seguridad, el endpoint `/api/portal/patrol-medical-pdf` ya rechaza `IST`/`N/A`).
- **Flag booleano `isPatrolLeaderAdult` desalineado:** `80` adultos responsables de patrulla activos tienen `isPatrolLeaderAdult = false` (solo 4 lo tienen en `true`). Aunque el portal ya los reconoce por `contingentRole`, conviene sincronizar este flag desde `/unidades` o mediante script de normalización.
- **Nombres con apellidos duplicados en `firstName`:** Algunos participantes importados traen nombre + apellidos completos dentro de `firstName` además de repetirlos en `lastName` / `secondLastName` (ej. `Martin Juan José Vivallo Muñoz` + `Vivallo Muñoz` o `José portaluppi osiac` + `Portaluppi Osiac`), provocando apellidos repetidos en encabezados y PDFs. Conviene limpiar esos registros en BD y/o deduplicar `firstName` respecto a `lastName` en las vistas.

### 6.4 Mejoras Técnicas y Funcionales Pendientes
- **Limpiar warnings de ESLint preexistentes:** Eliminar las variables sin usar `_ip` y `_rut` en `src/app/api/medical/[id]/route.ts` (línea 158).
- **Dossier PDF por Unidad (opcional):** Evaluar si los **Jefes de Unidad (`isUnitLeader`)** deben poder descargar un PDF consolidado de las 4 patrullas de su unidad desde `/portal`.
- **Campaña de completado de fichas desde `/crm`:** Enviar recordatorio masivo a apoderados/participantes con enlace a `/portal` para firmar consentimiento médico, completar peso, pasaporte, alergias a fármacos/NKDA y revisar refuerzo de tétanos.
- **Revisión médica del glosario INN/PL:** Validar con el equipo médico del contingente los nuevos medicamentos de texto libre que ingresen las familias para ampliar `CLINICAL_DICTIONARY` en `src/lib/medicalTranslation.ts`.

### 6.5 Datos Incompletos en Finanzas, Devoluciones, CRM, Retiros y Módulos (`WSJ-2027` — 1.360 participantes)
- **Fechas históricas de Baja (`Participant.withdrawnAt`) — `371/371` retirados sin fecha:** la columna `withdrawnAt` quedó agregada y sincronizada en Supabase (`5454e0f`) con autocompletado para bajas futuras, pero los `371` registros `RETIRADO` históricos permanecen con `withdrawnAt = null` (pendiente backfill desde la planilla oficial vía `/api/import` columna `Fecha Baja (AAAA-MM-DD)` o script).
- **Fecha histórica de Inscripción (`Participant.createdAt`):** `Participant` no tiene columna dedicada para la marca temporal original del formulario; los `987` participantes activos migrados inicialmente conservan como `createdAt` la fecha de carga en BD (`17/11/2026`), reflejando fecha real solo los ingresos posteriores.
- **Planes de Pago (`PaymentPlan`) — `5` participantes sin plan (`planId = null`):** de `1.360` participantes, `1.355` están vinculados a los `65` planes y `379` cuotas; los `5` restantes tienen `feeType = null` y `targetFeeUSD = 0` (`3` en `RETIRADO`/`BAJA` y `2` en `CONFIRMADO` sin tipo de cuota — consultables en Supabase con `WHERE "planId" IS NULL AND "feeType" IS NULL`).
- **Solicitudes de Devolución (`RefundRequest`) — `96` solicitudes con monto `0`:** `96/96` importadas y vinculadas con participantes y cuentas bancarias completas (`0` sin cuenta), todas con `requestedAmount = 0` y estado `PENDING_REVIEW` porque la planilla de Google Forms (`Respuestas de formulario 1`) no incluye columna de monto ni retenciones.
- **Correos e Incidencias (`EmailMessage` / `Incident`):** `628` de `657` correos aún tienen `bodyText = null` y `bodyHtml = null` (conservan `snippet`; se hidratan al abrir cada hilo o resincronizando); `240` de `657` correos y `170` de `334` tickets no tienen `participantId` asociado; `264` tickets permanecen abiertos (`ABIERTA` / `EN_PROCESO`).
- **Módulos sin registros cargados o con carga parcial:** `0` `EventUnit` y `0` `EventPatrol` en `/unidades` (participantes solo con `unitName`/`patrolName`), `0` de `1.360` en `ParticipantInsurance` (`/seguros`), `0` de `1.360` en `ParticipantLogistics` (`/logistica`), y `438` de `1.360` participantes totales sin `MedicalRecord` (`922` cargadas en total; `72` faltantes entre los `989` activos, ver 6.2).

### 6.6 Tareas Operativas, Formularios e Infraestructura Pendientes
- **Backfill de `withdrawnAt` y evaluación de fecha de inscripción original:** cargar fechas históricas de baja para los `371` retirados (vía Excel `Fecha Baja (AAAA-MM-DD)` o script) y definir si se agrega `enrolledAt` para los `987` registros migrados.
- **Comparar y alinear `/inscripcion/[eventCode]` con el Google Form oficial:** revisar campo a campo `src/components/PublicRegistrationClient.tsx` y `/api/public/register` frente al Google Form oficial (el formulario exige login en `accounts.google.com`; pendiente aportar PDF, capturas o encabezados de la planilla de respuestas).
- **Tesorería — Revisar las `96` Solicitudes de Devolución** (`/presupuesto` → pestaña **Devoluciones**): definir monto a devolver (cruzando con `totalPaidSheet` y retenciones aplicables) y **Aprobar**, **Rechazar** (con motivo) o **Marcar como Pagada**.
- **Regularizar los `2` participantes `CONFIRMADO` sin `feeType`:** confirmar si son becas/exentos o asignarles plan/categoría en `/nomina`.
- **Activar Google Apps Script en los Google Forms reales:** el backend y secreto ya quedaron configurados y verificados en vivo (`GOOGLE_FORMS_WEBHOOK_SECRET` en Vercel + `/api/webhooks/google-forms` habilitado en `src/proxy.ts` en `1ed1e6b`). Solo resta pegar y activar el trigger `onFormSubmit` (`scripts/google_forms_webhook.gs`) en cada planilla de respuestas (Inscripción y Devoluciones) usando el **mismo** `WEBHOOK_SECRET`, cambiando únicamente `FORM_TYPE` (`'INSCRIPCION'` o `'DEVOLUCION'`) y `EVENT_CODE`.
- **Poblar Unidades y Patrullas en `/unidades`:** crear registros en `EventUnit`/`EventPatrol` o migrar los valores actuales de `unitName`/`patrolName`.
- **Cargar Seguros (`/seguros`) y Logística (`/logistica`)**, atender los `264` tickets abiertos y vincular manualmente los correos/tickets sin participante en `/crm`.
- **Infraestructura (opcional — migración desde Vercel a VPS Hostinger):** si se decide migrar, agregar `output: 'standalone'` en `next.config.ts` + `Dockerfile` (Coolify/Docker) o configurar Node 22 + PM2 + Nginx/Caddy con HTTPS y swap, actualizando `NEXT_PUBLIC_APP_URL`, `GOOGLE_REDIRECT_URI` (en Google Cloud Console) y webhooks de Fillout y Google Forms (no viable en hosting compartido PHP/MariaDB sin reescritura completa).

### 6.7 App Móvil Nativa, PWA y Geolocalización Pendientes
- **Verificación en dispositivo real de la PWA (`39afc34`):** Recargar la PWA instalada en `/portal`, tocar **"Activar Push"** y **"Enviar Ubicación Ahora"** aceptando permisos de Notificaciones y Ubicación, y confirmar en `/nomina` → **Geolocalizar** que el dispositivo responde y se grafica en el mapa. *(En iOS Web Push solo funciona abriendo la PWA desde el ícono agregado a la pantalla de inicio.)*
- **Compilar App Nativa Android e iOS (`mobile/`):** Seguir [`mobile/README.md`](../mobile/README.md) usando **EAS Build** (`npx eas build --platform android --profile preview` / `ios` / `production`), configurar credenciales **FCM v1** en EAS para Android y habilitar *Background Modes* (`location`, `remote-notification`) en Apple Developer para `cl.agsch.participantes`.
- **Google Maps OSFL (opcional):** El mapa funciona a **\$0** con OpenStreetMap + Leaflet (`supercluster`). Si se desea cambiar a Google Maps, vincular cuenta de facturación pospago en Google Cloud + solicitar créditos **Google for Nonprofits** (\$250 USD/mes), habilitar `Maps JavaScript API` y cargar `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` en Vercel (y opcionalmente `EXPO_ACCESS_TOKEN`).

---

## 7. Reglas de Trabajo del Proyecto
- Revisar siempre `AGENTS.md` (reglas de Next.js `16.4.6` en `node_modules/next/dist/docs/`).
- Verificar siempre con `npm run lint` y `npx tsc --noEmit` antes de hacer `git push origin master`.
- No commitear archivos `.env*`, credenciales ni datos personales (PII: nombres/RUTs) en la documentación del repositorio público.
