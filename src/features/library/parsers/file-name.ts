import { type BookFormat } from './formats.ts';

const EXT_TO_FORMAT: Record<string, BookFormat> = {
  pdf: 'pdf',
  epub: 'epub',
  txt: 'txt',
  cbz: 'cbz',
  mobi: 'mobi',
  azw3: 'mobi',
  azw: 'mobi',
  prc: 'mobi',
  cbr: 'cbr',
  rar: 'cbr',
  zip: 'zip',
};

export const SUPPORTED_EXTENSIONS = Object.keys(EXT_TO_FORMAT);

export function formatFromFileName(name: string): BookFormat | null {
  const dot = name.lastIndexOf('.');
  if (dot < 0) return null;
  return EXT_TO_FORMAT[name.slice(dot + 1).toLowerCase()] ?? null;
}

/**
 * Título y autor a partir del nombre del archivo, para libros sin metadatos.
 * Reconoce "Autor - Título", "Título (Autor)" y limpia guiones bajos, puntos y etiquetas.
 */
export function parseFileName(fileName: string): { title: string; author?: string } {
  let base = fileName.replace(/\.[^.]+$/, '');
  base = base
    .replace(/[_]+/g, ' ')
    .replace(/\s*\[[^\]]*\]\s*/g, ' ') // [Z-Library], [epub]…
    .replace(/\s+/g, ' ')
    .trim();
  // "Un.Titulo.Con.Puntos" → "Un Titulo Con Puntos" (solo si no hay espacios)
  if (!base.includes(' ') && (base.match(/\./g) ?? []).length >= 2) base = base.replace(/\./g, ' ');

  const dash = /^(.{2,60}?)\s+[-–—]\s+(.+)$/.exec(base);
  if (dash) return { author: dash[1].trim(), title: dash[2].trim() };

  const paren = /^(.+?)\s*\(([^()]{2,60})\)$/.exec(base);
  if (paren && !/^\d{4}$/.test(paren[2].trim())) return { title: paren[1].trim(), author: paren[2].trim() };

  return { title: base || fileName };
}
