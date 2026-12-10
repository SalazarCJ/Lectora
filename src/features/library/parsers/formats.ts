// Re-exporta los tipos de formato sin acoplar los parsers a drizzle (los tests corren en Node).
// - cbz: ZIP de imágenes (.cbz). zip: ZIP genérico (.zip), se lee como cómic si tiene imágenes.
// - cbr: RAR de imágenes (.cbr, .rar). images: carpeta con una secuencia de imágenes.
export const BOOK_FORMATS = ['pdf', 'epub', 'txt', 'cbz', 'mobi', 'cbr', 'zip', 'images'] as const;
export type BookFormat = (typeof BOOK_FORMATS)[number];

/** Formatos que se leen como páginas-imagen (visor de cómic). */
export const IMAGE_BOOK_FORMATS: readonly BookFormat[] = ['cbz', 'cbr', 'zip', 'images'];

export function isImageBook(format: BookFormat): boolean {
  return IMAGE_BOOK_FORMATS.includes(format);
}

/** Etiqueta corta para insignias y portadas tipográficas. */
export function formatLabel(format: BookFormat): string {
  return format === 'images' ? 'IMG' : format.toUpperCase();
}

/** Imágenes que se pueden mostrar como páginas. */
export const PAGE_IMAGE_RE = /\.(jpe?g|png|gif|webp|bmp|tiff?|avif|heic)$/i;
