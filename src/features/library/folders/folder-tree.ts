/**
 * Lógica pura de carpetas: árbol de subcarpetas con nº de libros, rutas de URIs SAF/file y
 * solapamiento entre carpetas escaneadas. Sin React Native, probada en Node.
 */

export type FolderNode = {
  /** Ruta relativa a la carpeta elegida ('' = la propia carpeta). */
  path: string;
  name: string;
  depth: number;
  /** Libros en esta carpeta y todas sus subcarpetas. */
  bookCount: number;
  /** Libros directamente en esta carpeta. */
  directCount: number;
};

/**
 * Árbol de carpetas (en lista plana, en orden de lectura: cada carpeta seguida de sus
 * subcarpetas) a partir de las rutas relativas de los libros encontrados. Solo aparecen las
 * carpetas que contienen libros. El primer nodo es siempre la carpeta elegida (`path: ''`).
 */
export function buildFolderTree(bookPaths: string[], rootName: string): FolderNode[] {
  type Acc = { name: string; direct: number; total: number; children: Map<string, Acc> };
  const root: Acc = { name: rootName, direct: 0, total: 0, children: new Map() };

  for (const p of bookPaths) {
    const parts = p.split('/').filter(Boolean);
    parts.pop(); // el archivo
    let node = root;
    node.total++;
    for (const part of parts) {
      let child = node.children.get(part);
      if (!child) {
        child = { name: part, direct: 0, total: 0, children: new Map() };
        node.children.set(part, child);
      }
      child.total++;
      node = child;
    }
    node.direct++;
  }

  const out: FolderNode[] = [];
  const walk = (node: Acc, path: string, depth: number) => {
    out.push({ path, name: node.name, depth, bookCount: node.total, directCount: node.direct });
    [...node.children.values()]
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' }))
      .forEach((c) => walk(c, path ? `${path}/${c.name}` : c.name, depth + 1));
  };
  walk(root, '', 0);
  return out;
}

/** ¿`path` está dentro de `ancestor` (o es la misma)? Rutas relativas con '/'. */
export function isSameOrInsidePath(path: string, ancestor: string): boolean {
  if (ancestor === '' || path === ancestor) return true;
  return path.startsWith(ancestor.endsWith('/') || ancestor.endsWith(':') ? ancestor : `${ancestor}/`);
}

/**
 * Normaliza la selección del usuario: si se eligió una carpeta y también alguna de sus
 * subcarpetas, sobra la subcarpeta (ya está incluida). Devuelve las rutas ordenadas.
 */
export function collapseSelection(paths: Iterable<string>): string[] {
  const sorted = [...new Set(paths)].sort((a, b) => a.length - b.length || a.localeCompare(b));
  const kept: string[] = [];
  for (const p of sorted) if (!kept.some((k) => isSameOrInsidePath(p, k))) kept.push(p);
  return kept.sort((a, b) => a.localeCompare(b));
}

/**
 * Ruta "física" comparable de una URI de carpeta:
 * - SAF: `content://…/tree/primary%3ALibros/document/primary%3ALibros%2FNovelas`
 *   → `primary:Libros/Novelas` (el documento si lo hay; si no, el árbol).
 * - file:// → la ruta decodificada sin barra final.
 */
export function folderKeyOf(uri: string): string {
  const safe = (s: string) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  };
  if (uri.startsWith('content://')) {
    const doc = /\/document\/([^/]+)/.exec(uri)?.[1];
    const tree = /\/tree\/([^/]+)/.exec(uri)?.[1];
    const id = safe(doc ?? tree ?? uri);
    return id.replace(/\/+$/, '');
  }
  return safe(uri.replace(/^file:\/\//, '')).replace(/\/+$/, '');
}

export type FolderOverlap = { kind: 'same' | 'inside' | 'contains'; uri: string };

/**
 * Comprueba si una carpeta nueva coincide, está dentro de, o contiene a una ya escaneada.
 * Así se evita contar dos veces los mismos libros (y que "salten" de una carpeta a otra).
 */
export function findOverlap(newUri: string, existingUris: string[]): FolderOverlap | null {
  const key = folderKeyOf(newUri);
  for (const uri of existingUris) {
    const other = folderKeyOf(uri);
    if (other === key) return { kind: 'same', uri };
    if (isSameOrInsidePath(key, other)) return { kind: 'inside', uri };
    if (isSameOrInsidePath(other, key)) return { kind: 'contains', uri };
  }
  return null;
}

/** Etiqueta de una subcarpeta elegida: "Libros › Novelas › Clásicos". */
export function subfolderLabel(rootLabel: string, path: string): string {
  return path ? [rootLabel, ...path.split('/')].join(' › ') : rootLabel;
}
