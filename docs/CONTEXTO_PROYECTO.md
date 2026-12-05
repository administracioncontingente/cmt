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
- **Utilidades:** `xlsx` (importación/exportación Excel), `qrcode`.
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
- `/salud` y `/ficha-medica`: Fichas médicas y verificación OTP (`/api/medical/[id]`, `/api/medical/request-otp`, `/api/medical/verify-otp`).
- `/seguros`: Seguros de asistencia en viaje y pólizas por evento (`/api/insurance`).
- `/logistica`: Llegadas, salidas y logística de participantes (`/api/logistics`).
- `/kit`: Ítems de kit del evento y tallas por participante (`/api/kit`).
- `/documentos`: Gestión de documentos del evento (`/api/documents`).
- `/crm` y `/crm/reportes-envios`: Bandeja de correos Gmail sincronizados, agrupación por hilos, tickets/incidencias y envíos masivos (`/api/inbox`, `/api/inbox/bulk`, `/api/incidents`, `/api/webhooks/fillout`, `/api/webhooks/google-forms`).

### Portal y Flujos Públicos
- `/portal` y `/portal/acceso`: Portal del participante (`/api/portal/me`, `/api/portal/payments`, `/api/portal/medical`, `/api/portal/kit`, `/api/portal/tickets`, `/api/portal/refund-request`).
- `/inscripcion/[eventCode]`, `/pagos/[eventCode]`, `/eventos/[eventCode]`, `/medico/[code]`.

---

## 5. Cambios Recientes Destacados (Historial Git en `master`)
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

## 6. Reglas de Trabajo del Proyecto
- Revisar siempre `AGENTS.md` (reglas de Next.js `16.4.6` en `node_modules/next/dist/docs/`).
- Verificar siempre con `npm run lint` y `npx tsc --noEmit` antes de hacer `git push origin master`.
- No commitear archivos `.env*` ni credenciales.
