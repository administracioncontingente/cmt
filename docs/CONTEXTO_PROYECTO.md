# Contexto del Proyecto — Gestión de Contingente (AGSCH / CMT)

Documento de traspaso y referencia técnica para continuar el desarrollo desde cualquier máquina o Remote Project de Antigravity.

---

## 1. Infraestructura y Despliegue (No duplicar)
- **Repositorio GitHub:** `administracioncontingente/cmt` (rama principal: `master`).
- **Hosting / Deploy:** Vercel (`agsch/cmt-daqj`), con auto-deploy desde `master`.
- **Base de datos:** PostgreSQL en Supabase (esquema gestionado con Prisma 6.4.1).
- **Variables de entorno:** `.env` y `.env.local` están ignorados por Git (`.gitignore`). En un nuevo entorno remoto que necesite acceso a BD o APIs externas, copiar las variables desde **Vercel (`agsch/cmt-daqj` → Settings → Environment Variables)** o desde el `.env` local.

---

## 2. Stack Técnico
- **Framework:** Next.js `16.4.6` (App Router) + React `19.3.0` + TypeScript `5`.
- **Estilos:** Tailwind CSS `4.3.3` + `lucide-react`.
- **ORM / BD:** Prisma `^6.4.1` (`@prisma/client`) sobre PostgreSQL (`pg`).
- **Autenticación:** JWT con `jose` y hashes con `bcryptjs` (sesión admin + portal de participantes mediante magic links y OTP médico).
- **Utilidades:** `xlsx` (importación/exportación Excel), `qrcode`, `pdf-lib` + `@pdf-lib/fontkit` (generación de PDFs Unicode con fuentes `LiberationSans` en `src/assets/fonts/`).
- **Comandos clave:**
  - `npm run lint` (`eslint`)
  - `npx tsc --noEmit`
  - `npm run build` (`prisma generate && next build`)
  - `npx prisma db push` (para sincronizar cambios de `prisma/schema.prisma` con Supabase)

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
- `/presupuesto`: Presupuesto jerárquico de 3 niveles con descripciones editables, transacciones y rendiciones/anticipos (`/api/budget`, `/api/budget/nodes`, `/api/budget/transactions`, `/api/budget/advances`).
- `/unidades`: Gestión de Unidades, Patrullas, jefes de unidad, adultos responsables y asignación de miembros (`/api/units`).
- `/salud`, `/ficha-medica` y `/medico/[code]`: Fichas médicas trilingües (`EN / PL / ES`) adaptadas a estándares de urgencias polacas (SOR) y WSJ 2027 (`/api/medical/[id]`, `/api/medical/qr/[code]`, `/api/medical/request-otp`, `/api/medical/verify-otp`, `src/lib/medicalCatalog.ts`, `src/lib/medicalTranslation.ts`). Incluye alergias a medicamentos (NKDA), matriz estructurada de 17 alérgenos WSJ, plan de acción ante crisis, vacunación (Tétanos con alerta automática ≥5/≥10 años, Difteria, KZM, MMR), accesibilidad/movilidad/baños neutros/carpa grande/cuidador, sensibilidad sensorial, pasaporte/EKUZ, marcación E.164, herencia automática de póliza de seguro y privacidad RODO (`noindex, nofollow`).
- `/seguros`: Seguros de asistencia en viaje y pólizas por evento (`/api/insurance`).
- `/logistica`: Llegadas, salidas y logística de participantes (`/api/logistics`).
- `/kit`: Ítems de kit del evento y tallas por participante (`/api/kit`).
- `/documentos`: Gestión de documentos del evento (`/api/documents`).
- `/crm` y `/crm/reportes-envios`: Bandeja de correos Gmail sincronizados, agrupación por hilos, tickets/incidencias y envíos masivos (`/api/inbox`, `/api/inbox/bulk`, `/api/incidents`, `/api/webhooks/fillout`, `/api/webhooks/google-forms`).

### Portal y Flujos Públicos
- `/portal` y `/portal/acceso`: Portal del participante (`/api/portal/me`, `/api/portal/payments`, `/api/portal/medical`, `/api/portal/patrol-medical-pdf`, `/api/portal/kit`, `/api/portal/tickets`, `/api/portal/refund-request`).
- `/inscripcion/[eventCode]`, `/pagos/[eventCode]`, `/eventos/[eventCode]`, `/medico/[code]`.

---

## 5. Cambios Recientes Destacados (Historial Git en `master`)
- **Dossier Médico PDF de Patrulla en Portal (`/portal` y `/api/portal/patrol-medical-pdf`):** Los Adultos Responsables de Patrulla activos pueden consultar el resumen de triage de su patrulla y descargar un PDF (`pdf-lib` + `@pdf-lib/fontkit` con fuentes Unicode `LiberationSans` en `src/assets/fonts/` para soporte completo ES/PL/EN) con portada de triage, fichas clínicas individuales y códigos QR embebidos (`/medico/[code]`), con autorización estricta por patrulla activa (`src/lib/patrolMedical.ts`, `src/lib/patrolMedicalPdf.ts`, `src/components/portal/PortalPatrolMedicalCard.tsx`).
- **Ficha Médica WSJ / Estándar SOR Polonia:** Ampliación de `MedicalRecord` y `Participant` (pasaporte, nivel de inglés, alergias a medicamentos/NKDA, matriz de 17 alérgenos WSJ, plan de acción ante crisis, tétanos/difteria/KZM/MMR, energía/CPAP, movilidad, discapacidad, baños neutros, carpa grande, cuidador, sensibilidad sensorial), mejoras al traductor clínico con principios activos INN (`src/lib/medicalTranslation.ts`), catálogo clínico (`src/lib/medicalCatalog.ts`), herencia de seguro en `/api/medical/qr/[code]`, marcación E.164, notación polaca `0+/0-`, RODO `noindex` y sincronización de 921 fichas desde la planilla oficial.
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

---

## 7. Reglas de Trabajo del Proyecto
- Revisar siempre `AGENTS.md` (reglas de Next.js `16.4.6` en `node_modules/next/dist/docs/`).
- Verificar siempre con `npm run lint` y `npx tsc --noEmit` antes de hacer `git push origin master`.
- No commitear archivos `.env*` ni credenciales.
