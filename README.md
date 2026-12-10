# Lectora

Lector de libros multi-formato (PDF, EPUB, MOBI/AZW3, CBZ, TXT) con Expo SDK 58, offline-first (SQLite + Drizzle). Todo se guarda en el dispositivo; no hay sincronización en la nube.


https://github.com/user-attachments/assets/6d3932de-a1c0-4a4a-a50c-67cc6664ac72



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
src/features/stats/           racha, tiempo total, páginas por semana, págs/hora
```

