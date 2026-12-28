# Manual de Usuario Oficial
## Sistema de Gestión del Contingente Nacional • 26° World Scout Jamboree (Polonia 2027)
### Asociación de Guías y Scouts de Chile (AGSCH)

---

## 📋 Índice
1. [Introducción y Objetivos](#1-introducción-y-objetivos)
2. [Arquitectura Multi-Evento y Permisos Granulares](#2-arquitectura-multi-evento-y-permisos-granulares)
   - [2.1 Selector de Eventos en Tiempo Real](#21-selector-de-eventos-en-tiempo-real)
   - [2.2 Matriz de Roles y Permisos](#22-matriz-de-roles-y-permisos)
   - [2.3 Creación de Eventos y Asignación de Equipos](#23-creación-de-eventos-y-asignación-de-equipos)
3. [Módulo Administrativo (CRM del Contingente)](#3-módulo-administrativo-crm-del-contingente)
   - [3.1 Inicio de Sesión](#31-inicio-de-sesión)
   - [3.2 Dashboard y Estadísticas Financieras](#32-dashboard-y-estadísticas-financieras)
   - [3.3 Gestión y Búsqueda de Participantes](#33-gestión-y-búsqueda-de-participantes)
   - [3.4 Ficha Detallada del Participante](#34-ficha-detallada-del-participante)
   - [3.5 Registro y Conciliación de Pagos](#35-registro-y-conciliación-de-pagos)
   - [3.6 Exportación de Datos a Excel](#36-exportación-de-datos-a-excel)
4. [Portal de Ficha Médica Tri-Lingüe (Apoderados y Participantes)](#4-portal-de-ficha-médica-tri-lingüe-apoderados-y-participantes)
   - [4.1 Acceso Seguro con RUT y Correo](#41-acceso-seguro-con-rut-y-correo)
   - [4.2 Verificación de Identidad con Código OTP (6 dígitos)](#42-verificación-de-identidad-con-código-otp-6-dígitos)
   - [4.3 Formulario Clínico y Secciones Médicas](#43-formulario-clínico-y-secciones-médicas)
   - [4.4 Motor de Traducción Automática (Español, Inglés, Polaco)](#44-motor-de-traducción-automática-español-inglés-polaco)
   - [4.5 Declaración y Consentimiento de Emergencia](#45-declaración-y-consentimiento-de-emergencia)
   - [4.6 Generación del Carnet y Código QR de Emergencia](#46-generación-del-carnet-y-código-qr-de-emergencia)
5. [Portal de Emergencia Médica en Campamento (Polonia)](#5-portal-de-emergencia-médica-en-campamento-polonia)
   - [5.1 Escaneo del Código QR](#51-escaneo-del-código-qr)
   - [5.2 Selector Rápido de Idioma (Polski / English / Español)](#52-selector-rápido-de-idioma-polski--english--español)
   - [5.3 Detección de Condiciones Críticas (Alergias Severas, EpiPen, Cadena de Frío)](#53-detección-de-condiciones-críticas-alergias-severas-epipen-cadena-de-frío)
   - [5.4 Marcación Rápida de Teléfonos de Emergencia y Seguro de Viaje](#54-marcación-rápida-de-teléfonos-de-emergencia-y-seguro-de-viaje)
6. [Resolución de Dudas Frecuentes (FAQ)](#6-resolución-de-dudas-frecuentes-faq)

---

## 1. Introducción y Objetivos
El **Sistema de Gestión del Contingente AGSCH Polonia 2027** es una plataforma web integral diseñada para coordinar a más de 1.300 participantes chilenos (jóvenes, dirigentes, miembros del IST y equipo de gestión CMT) que participarán en el 26° Jamboree Scout Mundial en Gdansk, Polonia.

### Objetivos Clave:
* **Control Financiero:** Seguimiento riguroso de cuotas oficiales fijadas en dólares estadounidenses (USD) y registro de transferencias bancarias.
* **Seguridad y Salud en el Extranjero:** Levantamiento previo de antecedentes médicos validados por los apoderados legales y traducidos clínicamente a inglés y polaco.
* **Respuesta Rápida en Emergencias:** Visualización instantánea del historial clínico en caso de incidentes en Polonia mediante credenciales físicas con código QR.

---

## 2. Arquitectura Multi-Evento y Permisos Granulares

La plataforma soporta múltiples eventos scouts simultáneos (Jamborees Mundiales, Moots, Paxtu Nacionales, etc.). Cada evento opera de forma aislada e independiente con sus propios participantes, cuotas, moneda (USD, EUR, CLP) y equipo de gestión.

### 2.1 Selector de Eventos en Tiempo Real
En la barra superior de navegación, el usuario encontrará el **Selector de Eventos**:
* Muestra la bandera/emoji del evento activo (ej: 🇵🇱 Polonia 2027, 🇵🇹 Portugal 2029, 🇨🇱 Paxtu 2026), su moneda oficial y el rol específico que posee el usuario en dicho evento.
* Al hacer clic, se despliega la lista de todos los eventos a los que tiene acceso. Con un solo clic cambia de evento y todo el CRM (estadísticas, recaudación, participantes y planes de cuotas) se sincroniza instantáneamente.

### 2.2 Matriz de Roles y Permisos Granulares

| Rol | Alcance | Finanzas y Pagos | Fichas Médicas | Participantes | Gestión de Equipo |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **`SUPER_ADMIN`** | **Global (Todos los eventos)** | ✅ Total | ✅ Total | ✅ Total | ✅ Crea eventos y asigna equipos |
| **`EVENT_ADMIN`** | **Evento Específico** | ✅ Total | ✅ Total | ✅ Total | ✅ Asigna miembros a su evento |
| **`TREASURER`** | **Evento Específico** | ✅ Registro / Conciliación | ❌ Sin acceso clínico | 👁️ Consulta | ❌ |
| **`MEDICAL_STAFF`** | **Evento Específico** | ❌ | ✅ Fichas, Alergias, EpiPen | 👁️ Consulta | ❌ |
| **`COORDINATOR`** | **Evento Específico** | ❌ | ❌ | ✅ Edita patrullas / unidades | ❌ |
| **`VIEWER`** | **Evento Específico** | 👁️ Solo lectura | ❌ | 👁️ Solo lectura | ❌ |

### 2.3 Creación de Eventos, Equipo y Campos Personalizados por Evento (JSON)
Desde el botón **"Administrar Evento y Equipo de Permisos"** en el selector:
1. **Pestaña "Equipo y Permisos":** Los administradores pueden invitar o asignar usuarios por su correo electrónico, asignándoles su rol específico (`EVENT_ADMIN`, `TREASURER`, `MEDICAL_STAFF`, etc.) y cargo oficial.
2. **Pestaña "Campos del Evento (JSON)":** Permite configurar de forma independiente los campos adicionales que cada evento almacena en `Participant.eventData` (esquema `Event.customFieldsSchema`):
   * Soporta tipos `text`, `textarea`, `select`, `email`, `date`, `boolean` y `language_matrix` (matriz MCER de 4 habilidades).
   * Permite activar/desactivar edición desde el portal (`/portal`), reordenar o eliminar campos y cargar la plantilla base **WSJ (24 campos)** con un clic.
3. **Pestaña "Crear Nuevo Evento":** Exclusivo para `SUPER_ADMIN`. Permite registrar nuevos eventos indicando código único (ej: `JAMBOREE-2031`), nombre, país, moneda de cobro y fechas.

---

## 3. Módulo Administrativo (CRM del Contingente)

### 3.1 Inicio de Sesión
1. Ingrese a la ruta `/login` en el dominio de la plataforma.
2. Escriba sus credenciales autorizadas:
   * **Usuario:** `admin@agsch.cl` o `administracioncontingente@guiasyscoutschile.cl`
   * **Contraseña:** `admin123`
3. Haga clic en **"Ingresar al Sistema"**. Se generará una sesión encriptada de 7 días.

### 3.2 Dashboard y Estadísticas Financieras
En la parte superior de la vista principal encontrará las tarjetas métricas en tiempo real:
* **Total Recaudado (USD):** Suma global de todos los pagos validados.
* **Porcentaje de Recaudación:** Avance respecto a la meta financiera total del contingente.
* **Participantes al Día:** Cantidad y porcentaje de personas sin deuda vencida a la fecha.
* **Participantes en Mora / Deuda:** Cantidad de personas con cuotas pendientes.
* **Fichas Médicas Completadas:** Indicador de cumplimiento sanitario del contingente.

### 3.3 Gestión y Búsqueda de Participantes
La tabla principal permite ordenar, paginar y filtrar al contingente:
* **Buscador en Vivo:** Escriba el RUT (con o sin puntos), Nombre, Apellido, Código de Cupo (ej: `PAR014`, `IST106`), o Grupo Scout.
* **Filtros Rápidos:**
  * Por Rol: `Participante / Joven`, `Dirigente`, `IST`, `CMT`.
  * Por Estado Financiero: `Total Pagado`, `Al Día`, `Adeuda`, `Baja`.
  * Por Territorio: `SUR`, `CENTRO`, `NORTE`.
  * Por Estado de Ficha Médica: `Completada`, `Pendiente`, `Alergia Severa`.

### 3.4 Ficha Detallada del Participante
Al hacer clic en cualquier fila de la tabla, se abrirá el modal con 4 pestañas:
1. **Datos Personales y Scout:** Cédula, nombre alternativo (`chosenName`), fecha de nacimiento, país y lugar de nacimiento, religión, filiación (nombres de madre/padre y apellido materno), edad al campamento, Zona, Distrito, Grupo (más otro grupo/organización scout), rol solicitado y nivel de formación. Incluye tarjetas de **Documento de Viaje / Pasaporte** (tipo, número, país, emisión, vencimiento y respaldo), **Autorizaciones y Consentimientos** (autorización de participación, GDPR, términos aceptados y firma) y **Campos Específicos del Evento (JSON)** (apoderado del evento, niveles MCER de idiomas y sección condicional Schengen/Visa).
2. **Logística y Asignación:** Territorio, Unidad, Patrulla asignada, talla de uniforme oficial y estado de registro en Polonia.
3. **Historial de Pagos y Cuotas:** Desglose de cuotas requeridas vs. abonos realizados, con saldo a favor o deuda final en USD.
4. **Ficha Médica WSJ:** Vista previa del estado de la ficha, tipo de sangre, alergias registradas y botón para **Copiar enlace directo de llenado para enviar por WhatsApp al apoderado**.

*(En el **Portal del Participante `/portal`**, las familias pueden consultar y editar sus datos personales extendidos, pasaporte y los campos JSON habilitados para el portal; los consentimientos legales, rol solicitado y campos administrativos de visa permanecen en solo lectura.)*

### 3.5 Registro y Conciliación de Pagos
Para registrar un nuevo abono:
1. Abra la ficha del participante.
2. En la pestaña de Pagos, presione **"+ Registrar Abono"**.
3. Ingrese:
   * Monto en USD (o equivalente registrado).
   * Fecha de la operación.
   * Método de pago (Transferencia, Depósito, etc.).
   * Número de documento / Comprobante bancario.
   * Observaciones adicionales.
4. Presione **"Guardar Abono"**. Los saldos y el estado del participante se recalcularán automáticamente.

### 3.6 Exportación de Datos a Excel y Carga Bulk Polonia
En la barra superior de herramientas, presione el botón **"Descargar Excel"**:
* Descarga una planilla `.xlsx` con todas las columnas demográficas, filiación, pasaporte, autorizaciones/GDPR, territoriales, logísticas y financieras del contingente, además de **columnas dinámicas** generadas automáticamente desde el esquema JSON del evento activo (`language_matrix` expandido en 4 habilidades) y cualquier clave adicional presente en `eventData`.
* Para la carga oficial en la plataforma del WSJ Polonia 2027, el equipo administrador dispone de [`scripts/wsj_poland_bulk_export.sql`](scripts/wsj_poland_bulk_export.sql) para ejecutar en Supabase SQL Editor y descargar el CSV con las 197 columnas exactas de la plantilla `Template-WSJ2026-pax.XLSX`.

---

## 4. Portal de Ficha Médica Tri-Lingüe (Apoderados y Participantes)

El portal médico está optimizado para teléfonos celulares y computadores en la ruta `/ficha-medica`.

### 4.1 Acceso Seguro con RUT y Correo
1. El apoderado ingresa el **RUT del participante** (ej: `21.345.678-4`).
2. Ingresa el **Correo electrónico registrado** (el correo del apoderado o del participante).
3. Presiona **"Continuar"**. El sistema valida que el participante exista y pertenezca al contingente.

### 4.2 Verificación de Identidad con Código OTP (6 dígitos)
Para garantizar que solo el tutor legal o el participante autorizado complete o modifique datos de salud:
1. El sistema genera un código numérico aleatorio de 6 dígitos con **vigencia de 15 minutos**.
2. El código se envía automáticamente al correo electrónico del apoderado.
3. El apoderado ingresa los 6 dígitos en la pantalla de verificación.
4. Al validar, se genera un token de sesión seguro con vigencia de 2 horas para completar el formulario.

> [!NOTE] En entornos de prueba o desarrollo, el código OTP se visualiza también en consola para facilitar auditorías técnicas sin depender de pasarelas SMTP externas.

### 4.3 Formulario Clínico y Secciones Médicas
El formulario (disponible en `/ficha-medica` y en el portal del participante `/portal`) cubre la totalidad de los estándares clínicos del **WSJ Polonia 2027** y de urgencias hospitalarias polacas (**SOR — *Szpitalny Oddział Ratunkowy***):
1. **Datos Biométricos y Grupo Sanguíneo:** Tipo y factor sanguíneo (con marca opcional si está confirmado por examen de laboratorio / carnet oficial), estatura en cm y **peso en kg con fecha de registro** (esencial para dosificación pediátrica y adolescente de emergencia).
2. **Contacto de Emergencia 24/7:** Nombre completo, parentesco, teléfono en formato internacional **E.164 (`+56...`)**, correo, **idioma que habla el contacto** (Español / Inglés / Polaco), nacionalidad y domicilio (resguardado solo para uso interno administrativo).
3. **Seguro Médico Internacional:** Compañía aseguradora, número de póliza y línea de asistencia 24/7. Si el participante no ingresa una póliza individual, la ficha QR hereda automáticamente la **póliza colectiva activa del evento** configurada en `/seguros`.
4. **Alergias a Medicamentos (NKDA) separadas de Alergias Alimentarias/Ambientales:**
   * **Bloque dedicado a Alergias a Fármacos** (penicilina, AINEs/ibuprofeno, látex, medios de contraste, anestésicos) con confirmación explícita **NKDA** (*No Known Drug Allergies / Brak znanych alergii na leki*).
   * **Matriz estructurada de los 17 alérgenos alimentarios WSJ** con nivel de severidad (`Leve`, `Moderada`, `Grave`, `Anafilaxia`), riesgo de anafilaxia y porte de autoinyector de epinefrina (**EpiPen**).
5. **Condiciones Crónicas y Plan de Acción ante Crisis:**
   * Diagnósticos crónicos (asma, diabetes tipo 1/2, epilepsia, celiaquía, condiciones neurodivergentes/discapacidades).
   * **Protocolo / Plan de Acción de Emergencia** (*Emergency Action Plan*): pasos concretos ante hipoglicemia, crisis convulsiva, crisis asmática o anafilaxia.
6. **Medicamentos Habituales (Principio Activo INN) y Equipamiento:**
   * Registro por **principio activo internacional (INN/DCI)** además de la marca comercial chilena (ya que marcas locales no existen en Polonia), dosis en mg/UI y horario.
   * Requerimientos críticos de campamento: **cadena de frío (2–8 °C)**, **carga de baterías médicas (ej. CPAP)** y **suministro eléctrico permanente**.
7. **Régimen Alimentario, Vacunación y Cirugías:**
   * Restricciones dietarias e intolerancias.
   * Vacunación estructurada: **Tétanos** (estado + año con alerta automática si han pasado ≥5 años para heridas sucias o ≥10 años), **Difteria**, **MMR / Sarampión** y **KZM (Encefalitis por garrapatas**, endémica en los bosques de Pomerania/Gdańsk).
   * Cirugías previas, prótesis, implantes y creencias religiosas que incidan en decisiones de salud.
8. **Accesibilidad, Movilidad y Sensibilidad Sensorial (WSJ):**
   * Requerimiento de **baños/duchas de uso género neutro**, **tienda de campaña de mayor tamaño**, movilidad (silla de ruedas, bastón/andador), discapacidades visibles/no visibles/sensoriales y necesidad de **adulto cuidador o asistente personal**.
   * **Comodidad en actividades y sensibilidad sensorial** (7 indicadores WSJ: agua/vela/kayak, natación, equilibrio, grandes aglomeraciones, luces intermitentes, ruidos fuertes y espacios confinados).

### 4.4 Motor de Traducción Automática (Español, Inglés, Polaco)
Al guardar la ficha:
* El motor clínico ([medicalTranslation.ts](file:///home/antigravity/administracioncontingente/cmt/src/lib/medicalTranslation.ts)) traduce diagnósticos, alérgenos, severidades, frecuencias de dosificación y **mapea marcas comerciales chilenas frecuentes a su principio activo internacional (INN)** en **Inglés** y **Polaco**.
* **Ejemplos de rigor terminológico aplicado:**
  * `Penicilina` ➔ EN: *Penicillin* ➔ PL: *Penicylina*
  * `Lantus` ➔ EN: *Insulin glargine (INN) [Lantus]* ➔ PL: *Insulina glargine (INN) [Lantus]*
  * `Eutirox` ➔ EN: *Levothyroxine (INN) [Eutirox]* ➔ PL: *Lewotyroksyna (INN) [Eutirox]*
  * `Asma bronquial` ➔ EN: *Bronchial asthma* ➔ PL: *Astma oskrzelowa*
  * `Celíaco / Sin Gluten` ➔ EN: *Strict Gluten-free diet (Celiac safe)* ➔ PL: *Ścisła dieta bezglutenowa*
  * `Porta EpiPen` ➔ EN: *Carries EpiPen (Auto-injector)* ➔ PL: *Posiada autowstrzykiwacz z adrenaliną (EpiPen)*
* Como respaldo clínico ante términos libres no estandarizados, la ficha QR en inglés o polaco conserva visible debajo el texto original en español (`ES:`) para verificación inmediata con un intérprete o médico del contingente.

### 4.5 Declaración y Consentimiento de Emergencia (Ley Médica Polaca)
El apoderado o participante mayor de edad debe aceptar la cláusula de autorización de atención médica de urgencia en territorio polaco e ingresar su Nombre Completo y RUT antes de firmar electrónicamente. En la ficha pública QR se destaca automáticamente la condición de **`OSOBA MAŁOLETNIA (<18)`** y el aviso de **doble consentimiento (`16–17` años)** conforme a los artículos 32 y 34 de la *Ustawa o zawodach lekarza i lekarza dentysty* de Polonia.

### 4.6 Generación del Carnet y Código QR de Emergencia
Una vez enviada la ficha:
* El sistema confirma la recepción exitosa.
* Se genera un **Código QR Único e Intransferible**.
* El apoderado puede imprimir la Ficha Clínica o descargar la tarjeta de emergencia en PDF/Imagen para plastificarla y adherirla a la credencial oficial del Jamboree.

---

## 5. Portal de Emergencia Médica en Campamento (Polonia)

Diseñado especialmente para el equipo médico polaco (*Harcerskie Ochotnicze Pogotowie Ratunkowe*, hospitales **SOR** en Gdańsk) y paramédicos internacionales del WSJ.

### 5.1 Escaneo del Código QR y Privacidad (RODO / GDPR)
Al escanear el código QR con cualquier teléfono inteligente o tablet de emergencias (sin necesidad de instalar ninguna app):
* Se abre directamente la URL pública protegida: `/medico/[qrAccessCode]` con cabeceras `no-store`, `Referrer-Policy: no-referrer` y directivas **`noindex, nofollow`** (RODO/GDPR) para impedir su indexación en buscadores.
* Por minimización de datos, el endpoint público QR **omite** la dirección domiciliaria chilena del contacto de emergencia, el RUT del firmante y la IP de registro (visibles solo para el equipo autorizado en el panel administrativo `/salud` y `/nomina`).

### 5.2 Selector Rápido de Idioma (English / Polski / Español)
En la esquina superior derecha, el personal médico puede alternar entre **🇬🇧 English**, **🇵🇱 Polski** y **🇨🇱 Español** con un solo toque, junto a la insignia de teléfonos de emergencia polacos **`PL 112 / 999`**.

### 5.3 Triage Clínico y Detección de Condiciones Críticas (Sin Fatiga de Alertas)
* 🔴 **Banner Rojo de Riesgo Vital:** Reservado estrictamente a condiciones críticas inmediatas (*alergia a medicamentos, anafilaxia/alergias severas, EpiPen, cadena de frío 2–8 °C, suministro eléctrico permanente, restricciones religiosas en salud o plan de acción ante crisis*). Los medicamentos de rutina y alergias leves se presentan en tarjetas dedicadas sin saturar la alerta roja.
* 💊 **Tarjeta Destacada de Alergias a Medicamentos (NKDA):** Muestra en rojo si existe alergia a fármacos, en verde **`NKDA — Brak znanych alergii na leki`** si se confirmó ausencia, o en ámbar solicitando confirmar antes de prescribir.
* 🩸 **Grupo Sanguíneo en Notación Polaca (`0+` / `0-`):** En modo polaco muestra `0+` / `0-` (convención oficial en Polonia), usa estilo neutro cuando es desconocido e incluye el aviso clínico de confirmación mediante prueba cruzada (*wymaga próby krzyżowej*) si no cuenta con verificación de laboratorio.
* 🛂 **Identificación Hospitalaria en Polonia:** Muestra **N° de Pasaporte y país emisor**, nacionalidad y segunda nacionalidad (con insignia **`EU/EEA (EKUZ/EHIC)`** si posee ciudadanía europea), nivel de inglés del participante y alerta si falta el peso en kg para dosificación.
* 💉 **Alerta Automática de Tétanos y Vacunas:** Advierte automáticamente si el paciente no está vacunado o si su última dosis antitetánica supera los **5 años** (heridas sucias de campamento) o **10 años**, además de mostrar Difteria, KZM y MMR.

### 5.4 Marcación Internacional E.164 y Cobertura de Seguro
* Todos los teléfonos se normalizan automáticamente a formato internacional **`tel:+56...`** para marcar con un toque desde teléfonos polacos, indicando el **idioma que habla el contacto** y destacando la línea **CMT Chile 24/7 (EN/ES)**.
* Botón de llamada directa a la **Central de Asistencia del Seguro de Viaje** (con herencia automática de la póliza colectiva del evento si no hay póliza individual registrada).

### 5.5 Filtros Clínicos y de Accesibilidad en Panel Administrativo (`/salud` y `/nomina`)
El equipo médico y logístico del contingente puede filtrar participantes por: `Completadas`, `Pendientes`, `Alergias a Medicamentos`, `Alergias Severas`, `Porta EpiPen`, `Cadena de Frío`, `Equipos / Electricidad (CPAP)`, `Movilidad / Discapacidad`, `Requiere Carpa Grande`, `Baños/Duchas Género Neutro` y `Requiere Cuidador / Asistente`.

### 5.6 Dossier Médico PDF de Patrulla para Adultos Responsables (`/portal`)
Los **Adultos Responsables de Patrulla** activos (con patrulla asignada) disponen de un módulo dedicado dentro del **Portal del Participante (`/portal`)**, visible tanto en la pestaña **Resumen** como en la parte superior de **Ficha Médica**:
* **Control de Acceso Estricto:** Solo los adultos responsables activos con patrulla real asignada pueden acceder; el servidor valida la sesión y restringe la descarga exclusivamente a los integrantes activos de su propia patrulla (excluyendo participantes retirados y unidades no-patrulla como `IST`/`CMT`).
* **Selector de Idioma (`Español`, `Polaco + ES (SOR)` e `Inglés + ES (WSJ)`):** Permite descargar el PDF en español para gestión en campamento, en polaco con referencia original en español para entregar directamente en urgencias/SOR en Polonia, o en inglés internacional del Jamboree.
* **Contenido del PDF (`/api/portal/patrol-medical-pdf`):**
  1. **Portada y Tabla de Triage de Patrulla:** Datos de unidad/patrulla, teléfono del adulto responsable, números de emergencia (`112 / 999`), línea CMT 24/7, seguro colectivo, KPIs de riesgo y tabla consolidada de todos los integrantes con edad, sangre, peso, alertas críticas y contacto de emergencia.
  2. **Ficha Clínica Individual por Integrante con Código QR Embebido:** Identificación hospitalaria (Pasaporte/RUT, edad, aviso de doble consentimiento `16–17` años, insignia `UE/EKUZ`), grupo sanguíneo (`0+/0-` en polaco), alergias a fármacos/NKDA, 17 alérgenos WSJ con severidad, condiciones crónicas y plan de acción, medicación diaria (INN) y cadena de frío/energía, vacunas (tétanos con aviso `≥5`/`≥10` años, difteria, KZM, MMR), accesibilidad/campamento, contacto E.164, seguro de viaje heredado y código QR escaneable a `/medico/[code]`.
* **Respaldo Offline:** Se recomienda que cada adulto responsable descargue y lleve el PDF en su teléfono (sin conexión) e imprima una copia física resguardada bajo confidencialidad (Ley 19.628 / RODO-GDPR).

---

## 6. Resolución de Dudas Frecuentes (FAQ)

### ¿Qué hago si el apoderado no recibe el código OTP de 6 dígitos?
1. Verifique que el correo ingresado coincida exactamente con el registrado en la base de datos institucional.
2. Revise la carpeta de correo no deseado (Spam).
3. Puede solicitar un nuevo código pasados 60 segundos con el botón *"Reenviar código"*.

### ¿Cómo actualizo una ficha si el participante cambió de medicación?
El apoderado puede volver a ingresar a `/ficha-medica` con el RUT y correo en cualquier momento. Al validar el nuevo código OTP, el sistema cargará los datos guardados anteriormente para que solo deba modificar lo necesario y volver a guardar.

### ¿Qué pasa si no hay conexión a internet en alguna actividad en el bosque polaco?
Se recomienda a todos los adultos responsables de patrulla descargar el **Dossier Médico PDF de Patrulla** desde `/portal` (en español y en versión **Polaco + ES**) para tenerlo disponible sin conexión en el teléfono e impreso en carpeta confidencial, y a cada participante portar su credencial con QR y copia física junto a su pasaporte.

---
*Documento emitido por el Equipo de Gestión del Contingente Nacional (CMT) • Asociación de Guías y Scouts de Chile.*
