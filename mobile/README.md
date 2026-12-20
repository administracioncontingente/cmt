# Portal AGSCH — App Móvil Android e iOS

Aplicación nativa construida con **Expo / React Native** que envuelve el **Portal del Participante AGSCH** en una WebView segura y agrega **compartición de ubicación on-demand** (en primer plano y en segundo plano) sincronizada con la sección **Nómina** del panel de administración.

## Características
1. **WebView del Portal del Participante (`/portal`)** con soporte de cookies de sesión (30 días), código OTP de 6 dígitos por correo, Magic Link (`agsch://`) y cambio entre integrantes del grupo familiar.
2. **Geolocalización On-Demand:**
   - Recibe notificaciones push silenciosas (`Expo Push` → FCM v1 / APNs) y despierta `expo-task-manager` para enviar `lat`, `lon` y `timestamp` cuando se otorgó el permiso **"Permitir siempre"**.
   - Respaldo automático con notificación push visible de 1 toque si el permiso es *"Mientras se usa"* o si el sistema operativo suspende procesos en segundo plano.
   - Panel nativo (`GPS Activo`) para pausar/activar el compartir ubicación, revisar permisos o enviar coordenadas manualmente.

## Variables de Entorno
Copia `.env.example` a `.env`:

```bash
cp .env.example .env
```

- `EXPO_PUBLIC_PORTAL_URL`: URL pública del portal Next.js (por defecto `https://cmt-agsch.vercel.app`).

## Desarrollo Local
```bash
npm install
npx tsc --noEmit
npx expo start
```
> Nota: Para probar notificaciones push silenciosas en segundo plano y permisos nativos de `expo-location` se requiere un **Development Build** (`eas build --profile development`), ya que Expo Go tiene limitaciones con tareas en segundo plano.

## Compilación para Android e iOS (EAS Build)
1. Inicia sesión en Expo: `npx eas login`
2. Configura el proyecto EAS: `npx eas build:configure`
3. Compilar APK instalable de pruebas (Android) y build interno (iOS):
   ```bash
   npx eas build --platform android --profile preview
   npx eas build --platform ios --profile preview
   ```
4. Compilar para tiendas (Google Play / App Store Connect):
   ```bash
   npx eas build --platform all --profile production
   ```
5. Recuerda cargar credenciales FCM v1 en EAS para Android (para envío vía Expo Push Service) y habilitar `Background Modes: Location updates & Remote notifications` en tu App ID de Apple (`cl.agsch.participantes`).
