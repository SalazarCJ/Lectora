import { Directory, File } from 'expo-file-system';

import { formatFromFileName } from '../parsers/file-name.ts';
import { type BookFormat, PAGE_IMAGE_RE } from '../parsers/formats.ts';
import { MIN_FOLDER_IMAGES } from './image-folder.ts';

export type ScannedFile = {
  uri: string;
  name: string;
  /** Ruta dentro de la carpeta raíz, p. ej. "Novelas/García Márquez/Cien años.epub". */
  relativePath: string;
  format: BookFormat;
  size: number;
  modifiedAt: number | null;
  /** Carpetas de imágenes: "nombre:tamaño" de cada imagen directa, para calcular su huella. */
  imageSeed?: string;
};

export type ScanOptions = {
  /** Profundidad máxima de subcarpetas (protección ante enlaces circulares). */
  maxDepth?: number;
  signal?: AbortSignal;
  /** Se llama cada vez que se encuentra un libro. */
  onFile?: (file: ScannedFile, foundSoFar: number) => void;
};

/** Carpetas que nunca contienen libros del usuario. */
const IGNORED_DIRS = new Set(['__MACOSX', 'node_modules', 'Android', 'LOST.DIR', '$RECYCLE.BIN']);

/**
 * Recorre recursivamente la carpeta raíz (SAF en Android, file:// en iOS) y devuelve
 * todos los archivos con formato soportado. Es iterativo (sin recursión de JS) y cede
 * el hilo entre carpetas para no congelar la UI en bibliotecas grandes.
 */
export const FileScannerService = {
  async scan(rootUri: string, options: ScanOptions = {}): Promise<ScannedFile[]> {
    const { maxDepth = 12, signal, onFile } = options;
    const root = new Directory(rootUri);
    if (!root.exists) throw new RootUnavailableError(rootUri);

    const found: ScannedFile[] = [];
    // `inCollection`: dentro de una carpeta de imágenes, las subcarpetas son sus capítulos
    const stack: { dir: Directory; path: string; depth: number; inCollection: boolean }[] = [
      { dir: root, path: '', depth: 0, inCollection: false },
    ];

    while (stack.length) {
      if (signal?.aborted) throw new ScanAbortedError();
      const { dir, path, depth, inCollection } = stack.pop()!;

      let children: (Directory | File)[];
      try {
        children = dir.list();
      } catch (e) {
        // Una subcarpeta sin permisos no debe abortar el escaneo completo.
        if (depth === 0) throw new RootUnavailableError(rootUri, e);
        continue;
      }

      const images: { name: string; size: number; modifiedAt: number | null }[] = [];
      const subdirs: { dir: Directory; path: string }[] = [];

      for (const child of children) {
        const name = child.name;
        if (!name || name.startsWith('.')) continue;
        const childPath = path ? `${path}/${name}` : name;

        if (child instanceof Directory) {
          if (depth < maxDepth && !IGNORED_DIRS.has(name)) subdirs.push({ dir: child, path: childPath });
          continue;
        }

        if (!inCollection && PAGE_IMAGE_RE.test(name)) {
          try {
            images.push({ name, size: child.size, modifiedAt: child.modificationTime ?? null });
          } catch {
            // imagen inaccesible
          }
          continue;
        }

        const format = formatFromFileName(name);
        if (!format) continue;

        let size = 0;
        let modifiedAt: number | null = null;
        try {
          size = child.size;
          modifiedAt = child.modificationTime ?? null;
        } catch {
          continue; // archivo inaccesible
        }
        if (size <= 0) continue;

        const scanned: ScannedFile = { uri: child.uri, name, relativePath: childPath, format, size, modifiedAt };
        found.push(scanned);
        onFile?.(scanned, found.length);
      }

      // Carpeta con varias imágenes = un libro de imágenes (sus subcarpetas, capítulos)
      const isCollection = images.length >= MIN_FOLDER_IMAGES;
      if (isCollection) {
        const dirName = dir.name || path.split('/').pop() || 'Imágenes';
        const scanned: ScannedFile = {
          uri: dir.uri,
          name: dirName,
          relativePath: path || dirName,
          format: 'images',
          size: images.reduce((n, i) => n + i.size, 0),
          modifiedAt: images.reduce<number | null>((m, i) => (i.modifiedAt != null && (m == null || i.modifiedAt > m) ? i.modifiedAt : m), null),
          imageSeed: images
            .map((i) => `${i.name}:${i.size}`)
            .sort()
            .join('\n'),
        };
        found.push(scanned);
        onFile?.(scanned, found.length);
      }
      for (const sub of subdirs) {
        stack.push({ ...sub, depth: depth + 1, inCollection: inCollection || isCollection });
      }

      // Cede el hilo de JS para que la UI pueda pintar el progreso.
      await new Promise((r) => setTimeout(r, 0));
    }

    return found;
  },
};

export class RootUnavailableError extends Error {
  constructor(
    readonly uri: string,
    readonly cause?: unknown,
  ) {
    super('No se puede acceder a la carpeta de la biblioteca. Vuelve a seleccionarla.');
  }
}

export class ScanAbortedError extends Error {
  constructor() {
    super('Escaneo cancelado');
  }
}
