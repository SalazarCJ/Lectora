# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Project

**Lectora**: a multi-format e-book reader (PDF, EPUB, MOBI/AZW3, CBZ, TXT) on Expo SDK 58 / React Native 0.88 (New Architecture). It is **offline-only**: everything lives on the device (SQLite + MMKV) and there is no cloud sync. Supabase sync was removed on purpose, so don't re-add it. The `dirty` / `updated_at` / `sync_state` / cloud-backup columns in the schema are leftovers and unused. UI text and code comments are in Spanish.

The app uses native modules (`react-native-pdf`, `react-native-pdf-thumbnail`, `react-native-mmkv`, `expo-sqlite`, …), so it **does not run in Expo Go**. It needs a development build. `android/` is generated (CNG) and gitignored.

## Commands

The package manager is npm (`package-lock.json`), so use `npx`, not `bunx`.

```bash
npx expo run:android        # build + install the dev client (first time / after native deps change)
npx expo start              # Metro only, for later runs
npm run typecheck           # tsc on the app AND on tests (tsconfig.test.json): run both
npx expo lint
npm test                    # node --test over src/**/*.test.ts
node --test src/features/library/parsers/parsers.test.ts                   # one test file
node --test --test-name-pattern="epub" src/features/library/parsers/parsers.test.ts  # filter by name
npm run db:generate         # drizzle-kit migration after editing src/db/schema.ts
npm run fonts:generate      # regenerate embedded OpenDyslexic font (reader/assets/opendyslexic.generated.ts)
```

EAS profiles (`eas.json`): `development` (dev client), `preview` (Android APK), `production`. Each one maps to an EAS Update channel of the same name.

## Tests run in plain Node, not in RN

Tests use `node:test` with Node's built-in TypeScript stripping. There's no Jest and no RN environment. So:
- Only pure-TS modules can be tested (parsers, selectors, `*-math.ts`, `ergonomics.ts`, `reader-tools.ts`). Anything a test imports, directly or transitively, must not import React Native, Expo modules, `@/` aliases, or the DB.
- Relative imports in those modules use explicit `.ts` extensions (`import { x } from './zip.ts'`; `allowImportingTsExtensions` is on). Keep that convention so Node can resolve them.
- To make logic testable, split it into a pure `foo.ts` (tested) and a service/hook that wires it to RN, like `progress-math.ts` with `progress-store.ts`.
- `tsconfig.json` excludes `*.test.ts`. They're typechecked by `tsconfig.test.json` (Node types).

## Architecture

**Routing** (`src/app/`): thin route files that render screens from `src/features/*/screens`. `index.tsx` redirects to `/onboarding` if no library folder has been chosen yet, otherwise to `/library`. `reader/[bookId].tsx` mounts `ReaderScreen` with `key={bookId}`, so switching books remounts the reader. The root `_layout.tsx` runs the Drizzle migrations before rendering anything. The splash screen stays up until they finish.

**Persistence**, in two stores:
- SQLite via Drizzle (`src/db/`): `library_roots`, `books`, `reading_progress`, `bookmarks`, `highlights`, `reading_sessions`. The DB is opened with `enableChangeListener`, so the UI uses live queries (`use-live-select.ts`, drizzle `useLiveQuery`) and refreshes automatically on writes. Migrations are `.sql` files bundled through Metro (`sourceExts` gets `sql`) and Babel `inline-import`. After `db:generate`, make sure `src/db/migrations/migrations.js` imports the new file.
- MMKV (`src/lib/storage.ts`, `prefs`): synchronous UI and reader preferences (`reader/store/reader-prefs.ts` hooks), plus a "hot" copy of reading progress. `ProgressStore` writes the position to MMKV on every page change and debounces it into SQLite (also on backgrounding). When a book opens, it takes the newer of the two.

**Library pipeline** (`src/features/library/`):
- `parsers/` is pure TS. Each format parser reads through the `ByteSource` interface (random-access `read(offset, len)`), so the same code runs over `expo-file-system` handles in the app and over buffers in tests. It includes its own ZIP reader (`zip.ts`) used by EPUB/CBZ.
- `services/`: `LibraryRootsService` manages the user-chosen folders (SAF `content://` URIs on Android). `FileScannerService` walks them. `LibraryScanService` orchestrates the phases (scanning → indexing by content fingerprint → extracting covers and metadata), and `CoverExtractorService` falls back to generated typographic covers. `file-source.ts` turns an Expo `File` into a `ByteSource` and falls back to a full read when a handle can't be opened.
- `selectors/` holds pure sorting and filtering for the shelf (tested).

**Reader** (`src/features/reader/`): `ReaderScreen` hosts one engine per format in `engines/` (PDF via `react-native-pdf`; EPUB via `@epubjs-react-native` in a WebView; TXT in a WebView; CBZ as images). Every engine implements the shared contract in `engines/types.ts`. It takes `ReaderEngineProps` (callbacks for position, TOC, selection, tap, errors) and exposes an imperative `ReaderEngineHandle` (page navigation, search, TTS text chunks, highlights). `CAPABILITIES[format]` says which tools each engine supports, and the chrome (`components/`) hides the rest. MOBI currently has no capabilities. Tap zones (`services/ergonomics.ts`) decide whether a tap turns the page or toggles the menu. Annotations and Markdown export live in `services/`.

**Stats** (`src/features/stats/`): streaks, total time, pages per week, and pages per hour, computed from `reading_sessions`.

**Styling**: NativeWind v4 (Tailwind 3) with `className`. The custom tokens are `paper`, `ink`, and `accent` in `tailwind.config.js`, and dark mode follows the system (`darkMode: 'media'`). Reader themes are separate (`reader/theme/reader-themes.ts`). Path aliases: `@/*` → `src/*`, `@/assets/*` → `assets/*`.
