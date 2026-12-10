/**
 * Vista del lector de páginas-imagen (cómics, carpetas de imágenes): 1 o 2 páginas,
 * lectura vertical continua, sentido de lectura, ajuste, recorte de márgenes y rotación.
 * Lógica pura (sin React Native), probada en Node.
 */

export type PageLayout = 'single' | 'double' | 'vertical';
export type ReadingDirection = 'ltr' | 'rtl';
export type PageFit = 'page' | 'width';
/** Porcentaje que se recorta de CADA borde de la página. */
export type MarginTrim = 0 | 4 | 8 | 12;
export type PageRotation = 0 | 90 | 180 | 270;

export type ComicView = {
  layout: PageLayout;
  direction: ReadingDirection;
  fit: PageFit;
  trim: MarginTrim;
  rotation: PageRotation;
};

export const DEFAULT_COMIC_VIEW: ComicView = {
  layout: 'single',
  direction: 'ltr',
  fit: 'page',
  trim: 0,
  rotation: 0,
};

export const PAGE_LAYOUTS: { id: PageLayout; label: string }[] = [
  { id: 'single', label: '1 página' },
  { id: 'double', label: '2 páginas' },
  { id: 'vertical', label: 'Vertical' },
];
export const READING_DIRECTIONS: { id: ReadingDirection; label: string }[] = [
  { id: 'ltr', label: 'Izq. → der.' },
  { id: 'rtl', label: 'Der. → izq. (manga)' },
];
export const PAGE_FITS: { id: PageFit; label: string }[] = [
  { id: 'page', label: 'Página entera' },
  { id: 'width', label: 'Ancho' },
];
export const MARGIN_TRIMS: { id: MarginTrim; label: string }[] = [
  { id: 0, label: 'No' },
  { id: 4, label: 'Suave' },
  { id: 8, label: 'Medio' },
  { id: 12, label: 'Fuerte' },
];

/** Normaliza valores guardados (MMKV) por si vienen de otra versión o corruptos. */
export function sanitizeComicView(v: Partial<Record<keyof ComicView, unknown>>): ComicView {
  const pick = <T>(value: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(value as T) ? (value as T) : fallback;
  return {
    layout: pick(v.layout, ['single', 'double', 'vertical'] as const, DEFAULT_COMIC_VIEW.layout),
    direction: pick(v.direction, ['ltr', 'rtl'] as const, DEFAULT_COMIC_VIEW.direction),
    fit: pick(v.fit, ['page', 'width'] as const, DEFAULT_COMIC_VIEW.fit),
    trim: pick(v.trim, [0, 4, 8, 12] as const, DEFAULT_COMIC_VIEW.trim),
    rotation: pick(v.rotation, [0, 90, 180, 270] as const, DEFAULT_COMIC_VIEW.rotation),
  };
}

export function nextRotation(r: PageRotation): PageRotation {
  return (((r + 90) % 360) as PageRotation);
}

/**
 * Agrupa las páginas (índices 0-based) en "pantallas". En 2 páginas la portada va sola,
 * como en un libro impreso abierto, y luego van de dos en dos.
 */
export function buildSpreads(pageCount: number, layout: PageLayout): number[][] {
  const out: number[][] = [];
  if (layout !== 'double') {
    for (let i = 0; i < pageCount; i++) out.push([i]);
    return out;
  }
  if (pageCount > 0) out.push([0]);
  for (let i = 1; i < pageCount; i += 2) out.push(i + 1 < pageCount ? [i, i + 1] : [i]);
  return out;
}

/** Pantalla que contiene la página `pageIndex` (0-based). */
export function spreadIndexOf(spreads: number[][], pageIndex: number): number {
  const i = spreads.findIndex((s) => s.includes(pageIndex));
  if (i >= 0) return i;
  return pageIndex < 0 ? 0 : Math.max(0, spreads.length - 1);
}

/**
 * Índice visual ↔ lógico en una lista horizontal: de derecha a izquierda la primera
 * pantalla queda a la derecha del todo. La función es su propia inversa.
 */
export function toDisplayIndex(index: number, count: number, direction: ReadingDirection): number {
  return direction === 'rtl' ? count - 1 - index : index;
}

/** Orden en pantalla de las páginas de una doble página (en manga, la primera a la derecha). */
export function visualOrder(spread: number[], direction: ReadingDirection): number[] {
  return direction === 'rtl' ? [...spread].reverse() : spread;
}

/** Escala que hace desaparecer `trim`% de cada borde (la vista recorta lo que sobra). */
export function trimScale(trim: MarginTrim): number {
  return 1 / (1 - (2 * trim) / 100);
}

export type PageBox = {
  /** Caja que ocupa la página en la lista (puede ser más alta que la pantalla). */
  boxWidth: number;
  boxHeight: number;
  /** Tamaño del elemento imagen ANTES de girarlo (se centra en la caja y se rota). */
  imageWidth: number;
  imageHeight: number;
  /** La caja es más alta que el área visible: hay que desplazarse dentro de la página. */
  scrolls: boolean;
};

/**
 * Tamaño de una página dentro del área `width`×`height`.
 * - `aspect` = alto / ancho de la imagen (null si aún no se conoce: se supone 1,42).
 * - page: la página entera visible. width: ocupa el ancho y se desplaza en vertical.
 * - Con rotación de 90°/270° la imagen se dibuja con los lados intercambiados.
 */
export function pageBox(
  width: number,
  height: number,
  aspect: number | null,
  fit: PageFit,
  rotation: PageRotation,
): PageBox {
  const a = aspect && aspect > 0 ? aspect : 1.42;
  const sideways = rotation === 90 || rotation === 270;
  const visualAspect = sideways ? 1 / a : a; // alto/ancho tal como se ve

  if (fit === 'width') {
    const contentHeight = Math.round(width * visualAspect);
    const boxHeight = Math.max(height, contentHeight);
    return {
      boxWidth: width,
      boxHeight,
      imageWidth: sideways ? contentHeight : width,
      imageHeight: sideways ? width : contentHeight,
      scrolls: contentHeight > height + 1,
    };
  }
  // Página entera: la caja es el área visible y la imagen "contain" dentro de ella
  return {
    boxWidth: width,
    boxHeight: height,
    imageWidth: sideways ? height : width,
    imageHeight: sideways ? width : height,
    scrolls: false,
  };
}

/** Alto de una página en lectura vertical continua (siempre a lo ancho). */
export function verticalItemHeight(width: number, aspect: number | null, rotation: PageRotation): number {
  const a = aspect && aspect > 0 ? aspect : 1.42;
  const sideways = rotation === 90 || rotation === 270;
  return Math.round(width * (sideways ? 1 / a : a));
}
