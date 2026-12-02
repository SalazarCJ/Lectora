import { Directory, File } from 'expo-file-system';

import { type BookFormat } from '../parsers/formats.ts';
import { formatFromFileName } from '../parsers/file-name.ts';

export type ScannedFile = {
  uri: string;
  name: string;
  /** Ruta dentro de la carpeta raíz, p. ej. "Novelas/García Márquez/Cien años.epub". */
  relativePath: string;
  format: BookFormat;
  size: number;
  modifiedAt: number | null;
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
    const stack: { dir: Directory; path: string; depth: number }[] = [{ dir: root, path: '', depth: 0 }];

    while (stack.length) {
      if (signal?.aborted) throw new ScanAbortedError();
      const { dir, path, depth } = stack.pop()!;

      let children: (Directory | File)[];
      try {
        children = dir.list();
      } catch (e) {
        // Una subcarpeta sin permisos no debe abortar el escaneo completo.
        if (depth === 0) throw new RootUnavailableError(rootUri, e);
        continue;
      }

      for (const child of children) {
        const name = child.name;
        if (!name || name.startsWith('.')) continue;
        const childPath = path ? `${path}/${name}` : name;

        if (child instanceof Directory) {
          if (depth < maxDepth && !IGNORED_DIRS.has(name)) {
            stack.push({ dir: child, path: childPath, depth: depth + 1 });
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
