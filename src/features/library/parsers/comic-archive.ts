import { type ByteSource } from './byte-source.ts';
import { PAGE_IMAGE_RE } from './formats.ts';
import { RarArchive, rarVersion } from './rar.ts';
import { ZipArchive } from './zip.ts';

/**
 * Archivo de imágenes (CBZ/ZIP/CBR/RAR) visto como una lista de páginas.
 * El tipo real se detecta por los primeros bytes, no por la extensión: muchos .cbr son en
 * realidad ZIP renombrados (y algún .cbz es un RAR).
 * Lógica pura (sin React Native), probada en Node.
 */
export interface ImageArchive {
  readonly kind: 'zip' | 'rar';
  readonly names: string[];
  read(name: string): Promise<Uint8Array>;
  /** false si ninguna página se puede extraer (p. ej. RAR comprimido o cifrado). */
  readonly readable: boolean;
}

export class NotAnArchiveError extends Error {
  constructor() {
    super('El archivo no es un ZIP ni un RAR válido.');
  }
}

export async function openImageArchive(source: ByteSource): Promise<ImageArchive> {
  const head = await source.read(0, 8);
  if (head[0] === 0x50 && head[1] === 0x4b) {
    const zip = await ZipArchive.open(source);
    return { kind: 'zip', names: zip.names, read: (n) => zip.read(n), readable: true };
  }
  if (rarVersion(head)) {
    const rar = await RarArchive.open(source);
    return { kind: 'rar', names: rar.names, read: (n) => rar.read(n), readable: rar.readable };
  }
  throw new NotAnArchiveError();
}

/** Compara como lo haría una persona: "2.jpg" antes que "10.jpg", sin distinguir mayúsculas. */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Páginas en orden natural, sin basura de macOS ni archivos ocultos. Las páginas sueltas en
 * la raíz van antes que las de las carpetas (suele ser la portada).
 */
export function listComicPages(names: string[]): string[] {
  return names
    .filter((n) => PAGE_IMAGE_RE.test(n))
    .filter((n) => !n.startsWith('__MACOSX/') && !n.split('/').some((seg) => seg.startsWith('.')))
    .sort((a, b) => {
      const da = a.lastIndexOf('/');
      const db = b.lastIndexOf('/');
      const dirA = da < 0 ? '' : a.slice(0, da);
      const dirB = db < 0 ? '' : b.slice(0, db);
      if (dirA !== dirB) {
        if (!dirA) return -1;
        if (!dirB) return 1;
        return naturalCompare(dirA, dirB);
      }
      return naturalCompare(a, b);
    });
}

export type ComicChapter = { label: string; page: number; depth: number };

/**
 * Capítulos = subcarpetas internas, en el orden de las páginas. Devuelve [] si todas las
 * páginas están en la misma carpeta (no hay nada a lo que saltar).
 */
export function comicChapters(pages: string[]): ComicChapter[] {
  const dirOf = (p: string) => {
    const i = p.lastIndexOf('/');
    return i < 0 ? '' : p.slice(0, i);
  };
  const dirs = new Set(pages.map(dirOf));
  if (dirs.size < 2) return [];

  // Prefijo común (p. ej. todo dentro de "MiComic/"): no aporta nada en el índice
  const all = [...dirs].filter(Boolean);
  let common = all[0]?.split('/') ?? [];
  for (const d of all) {
    const parts = d.split('/');
    let i = 0;
    while (i < common.length && parts[i] === common[i]) i++;
    common = common.slice(0, i);
  }
  if (dirs.has('')) common = [];

  const out: ComicChapter[] = [];
  let last: string | null = null;
  pages.forEach((p, i) => {
    const dir = dirOf(p);
    if (dir === last) return;
    last = dir;
    const parts = dir ? dir.split('/').slice(common.length) : [];
    out.push({
      label: parts.length ? parts[parts.length - 1] : 'Inicio',
      page: i + 1,
      depth: Math.max(0, parts.length - 1),
    });
  });
  return out;
}
