# Lectora

Lector de libros multi-formato (PDF, EPUB, MOBI/AZW3, CBZ, TXT) con Expo SDK 58, offline-first (SQLite + Drizzle) y sincronización con Supabase.

## Requisitos

- Node 20+ y un **development build**: la app usa módulos nativos (`react-native-pdf-thumbnail`, `expo-sqlite`…), así que **no funciona en Expo Go**.
- Android: JDK 17 + Android SDK para compilar en local, o EAS Build en la nube.

## Arrancar

```bash
npm install
npx expo run:android          # compila e instala el dev build (la 1.ª vez)
npx expo start                # siguientes veces, solo Metro
# o en la nube:  npx eas-cli@latest build --profile development --platform android
```

## Scripts

| Comando | Qué hace |
|---|---|
| `npm run typecheck` | TypeScript estricto (app + tests) |
| `npm test` | Tests en Node: parsers (EPUB/PDF/MOBI/CBZ) y lógica de la estantería |
| `npm run db:generate` | Genera una migración SQLite tras cambiar `src/db/schema.ts` |
| `npm run fonts:generate` | Regenera la fuente OpenDyslexic embebida para el lector EPUB |
| `npx expo lint` | ESLint |

## Estructura

```
src/app/                      rutas (Expo Router)
src/db/                       esquema Drizzle, cliente SQLite y migraciones
src/features/library/
  parsers/                    TypeScript puro, sin RN: zip, epub, pdf, mobi, cbz, nombres de archivo
  services/                   FileScanner, CoverExtractor, LibraryRoots, LibraryScan
  hooks/ components/ screens/ selectors/
src/features/reader/
  engines/                    PDF, EPUB, TXT, CBZ con un contrato común (ReaderEngineHandle)
  components/                 menú flotante, apariencia, índice/notas, búsqueda, TTS
  services/                   progreso + auto-guardado, anotaciones, exportación Markdown
src/features/sync/            CloudSyncService (push/pull LWW), motor, Realtime, copia en Storage, pantalla de cuenta
src/features/stats/           racha, tiempo total, páginas por semana, págs/hora
supabase/migrations/          esquema de la nube + RLS + Storage
```

## Nube (Supabase), opcional

La app funciona entera sin cuenta. Para sincronizar entre dispositivos:

1. En `.env.local`: `EXPO_PUBLIC_SUPABASE_URL` y `EXPO_PUBLIC_SUPABASE_ANON_KEY` (prefijo `EXPO_PUBLIC_`,
   si no Expo no las incluye en la app). Reinicia `npx expo start` tras cambiarlas.
2. En el panel de Supabase → **SQL Editor**, ejecuta una vez y en orden `supabase/migrations/0001_init.sql`
   (tablas, trigger last-write-wins, RLS, Realtime y bucket privado `books`) y `0002_grants.sql`
   (permisos de tabla para usuarios con sesión).
3. **Authentication → Sign In / Providers → Email**: si dejas activado «Confirm email», el enlace del correo
   confirma la cuenta aunque la página a la que redirige no cargue; después se inicia sesión en la app.


