import { type Ref } from 'react';

import { type Book, type Highlight } from '@/db/schema';

import { type ComicView } from '../services/comic-layout.ts';
import { type ReaderPosition } from '../services/progress-math.ts';
import { type Typography } from '../store/reader-prefs.ts';
import { type ReaderTheme } from '../theme/reader-themes.ts';

export type InitialPosition = {
  page: number;
  cfi?: string | null;
} | null;

export type TocItem = {
  id: string;
  label: string;
  depth: number;
  /** Destino: página (PDF/TXT) o href de capítulo (EPUB). */
  page?: number;
  href?: string;
};

export type SearchHit = {
  id: string;
  excerpt: string;
  page?: number;
  cfi?: string;
  /** Rango del término dentro de `excerpt`, para resaltarlo. */
  matchStart?: number;
  matchLength?: number;
};

/** Texto seleccionado por el usuario (para subrayar o guardar como cita). */
export type TextSelection = { text: string; cfiRange: string | null; page: number | null };

/** Qué herramientas admite cada motor (la UI oculta lo que no aplica). */
export type EngineCapabilities = {
  toc: boolean;
  search: boolean;
  speech: boolean;
  /** Subrayado dibujado sobre el texto (EPUB). En PDF se guarda como cita sin dibujar. */
  drawHighlights: boolean;
  selection: boolean;
  typography: boolean;
  /**
   * Panel "Vista": comic = 1/2 páginas, vertical, sentido, ajuste, recorte y rotación;
   * pdf = horizontal/vertical y sentido; null = solo el bloqueo de orientación.
   */
  viewModes: 'comic' | 'pdf' | null;
  /** Vista rápida de miniaturas de todas las páginas. */
  overview: boolean;
};

const TEXT = { drawHighlights: false, viewModes: null, overview: false } as const;
const COMIC: EngineCapabilities = {
  toc: true, // capítulos = subcarpetas internas
  search: false,
  speech: false,
  drawHighlights: false,
  selection: false,
  typography: false,
  viewModes: 'comic',
  overview: true,
};

export const CAPABILITIES: Record<Book['format'], EngineCapabilities> = {
  epub: { ...TEXT, toc: true, search: true, speech: true, drawHighlights: true, selection: true, typography: true },
  pdf: { ...TEXT, toc: true, search: false, speech: false, selection: true, typography: false, viewModes: 'pdf' },
  txt: { ...TEXT, toc: true, search: true, speech: true, selection: false, typography: true },
  mobi: { ...TEXT, toc: false, search: false, speech: false, selection: false, typography: false },
  cbz: COMIC,
  cbr: COMIC,
  zip: COMIC,
  images: COMIC,
};

/** Control imperativo del motor desde el menú (índice, búsqueda, TTS, deslizador…). */
export type ReaderEngineHandle = {
  goToPage: (page: number) => void;
  /** Página (o pantalla, en TXT) siguiente / anterior: zonas táctiles. */
  next: () => void;
  prev: () => void;
  goToTocItem: (item: TocItem) => void;
  goToSearchHit: (hit: SearchHit) => void;
  goToAnnotation: (a: { page: number | null; cfi: string | null }) => void;
  search?: (query: string) => Promise<SearchHit[]>;
  /**
   * Fuente de texto para TTS, por bloques: `startSpeech` devuelve el texto desde la
   * posición actual y `nextSpeech` avanza la vista al siguiente bloque y devuelve su texto
   * (null al final del libro).
   */
  startSpeech?: () => Promise<string | null>;
  nextSpeech?: () => Promise<string | null>;
  /** Dibuja o quita un subrayado (EPUB). */
  showHighlight?: (h: Highlight) => void;
  hideHighlight?: (h: Highlight) => void;
  clearSelection?: () => void;
  /** Abre la vista rápida de páginas (cómics). */
  openOverview?: () => void;
};

/** Contrato común de los motores de lectura (PDF, EPUB, TXT, CBZ). */
export type ReaderEngineProps = {
  book: Book;
  /** URI legible por el motor (file:// para PDF/EPUB; la original para TXT/CBZ). */
  uri: string;
  initial: InitialPosition;
  theme: ReaderTheme;
  typography: Typography;
  /** Subrayados existentes al abrir (EPUB los dibuja). */
  initialHighlights: Highlight[];
  /** Vista de páginas (modo, sentido, ajuste, recorte, rotación). Cómics y, en parte, PDF. */
  view: ComicView;
  /** Cada cambio de página/posición. El lector lo pasa al auto-guardado. */
  onPosition: (pos: ReaderPosition) => void;
  onToc: (items: TocItem[]) => void;
  onSelection: (sel: TextSelection | null) => void;
  onPressHighlight: (highlightId: string) => void;
  /**
   * Toque simple. `pageX` es la coordenada horizontal en pantalla (null si el motor no la
   * conoce); la pantalla decide si pasa página o muestra el menú según las zonas táctiles.
   */
  onTap: (pageX: number | null) => void;
  onError: (message: string) => void;
  ref?: Ref<ReaderEngineHandle>;
};
