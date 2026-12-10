import { Directory, File } from 'expo-file-system';

import { listComicPages } from '../parsers/comic-archive.ts';
import { PAGE_IMAGE_RE } from '../parsers/formats.ts';

/** Mínimo de imágenes directas para que una carpeta se trate como un "libro" de imágenes. */
export const MIN_FOLDER_IMAGES = 3;
/** Profundidad de subcarpetas-capítulo dentro de una carpeta de imágenes. */
const MAX_DEPTH = 4;

export type FolderImage = { uri: string; path: string };

/**
 * Imágenes de una carpeta y sus subcarpetas (capítulos), en orden natural de páginas.
 * `path` es la ruta relativa ("Cap 1/003.jpg"), igual que en un CBZ.
 */
export async function listFolderImages(dirUri: string): Promise<FolderImage[]> {
  const found: FolderImage[] = [];
  const stack: { dir: Directory; path: string; depth: number }[] = [{ dir: new Directory(dirUri), path: '', depth: 0 }];
  while (stack.length) {
    const { dir, path, depth } = stack.pop()!;
    let children: (Directory | File)[];
    try {
      children = dir.list();
    } catch (e) {
      if (depth === 0) throw e;
      continue;
    }
    for (const child of children) {
      const name = child.name;
      if (!name || name.startsWith('.')) continue;
      const childPath = path ? `${path}/${name}` : name;
      if (child instanceof Directory) {
        if (depth < MAX_DEPTH) stack.push({ dir: child, path: childPath, depth: depth + 1 });
      } else if (PAGE_IMAGE_RE.test(name)) {
        found.push({ uri: child.uri, path: childPath });
      }
    }
    await new Promise((r) => setTimeout(r, 0));
  }
  const byPath = new Map(found.map((f) => [f.path, f]));
  return listComicPages(found.map((f) => f.path)).map((p) => byPath.get(p)!);
}
