import { eq } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';
import { Directory, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { db } from '@/db/client';
import { books, type LibraryRoot, libraryRoots } from '@/db/schema';

import { collapseSelection, findOverlap, subfolderLabel } from '../folders/folder-tree.ts';
import { cleanDisplayText } from '../parsers/display-text.ts';
import { LibraryCache } from './library-cache.service.ts';

/**
 * Carpetas raíz de la biblioteca.
 *
 * Android: el selector del sistema (Storage Access Framework) devuelve una URI content://
 * y expo-file-system toma un permiso persistente, que sobrevive a reinicios.
 *
 * iOS: el acceso a una carpeta externa (iCloud Drive, "En mi iPhone") es de ámbito de
 * seguridad y puede perderse al reiniciar la app. Por eso en iOS siempre se añade también
 * la carpeta Documents de la app, visible en la app Archivos como "Lectora": lo que el
 * usuario copie ahí se escanea sin pedir permisos.
 */
export type PickedFolder = { uri: string; label: string };

export const LibraryRootsService = {
  /**
   * Abre el selector de carpetas del sistema. No añade nada todavía: el usuario elige después
   * el alcance (toda la carpeta o algunas subcarpetas). Devuelve null si cancela.
   */
  async pickDirectory(): Promise<PickedFolder | null> {
    let dir: Directory;
    try {
      dir = await Directory.pickDirectoryAsync();
    } catch (e) {
      if (/cancel/i.test(String(e))) return null;
      throw e;
    }
    if (!dir?.uri) return null;
    return { uri: dir.uri, label: labelFor(dir) };
  },

  async add(uri: string, label: string): Promise<LibraryRoot> {
    const existing = await db.select().from(libraryRoots).where(eq(libraryRoots.uri, uri)).get();
    if (existing) return existing;
    const root: LibraryRoot = { id: randomUUID(), uri, label, lastScanAt: null, createdAt: Date.now() };
    await db.insert(libraryRoots).values(root);
    return root;
  },

  /**
   * Añade las carpetas elegidas dentro de `picked` (rutas relativas; '' = toda la carpeta).
   * - Si una ya está escaneada, o está dentro de otra escaneada, se omite.
   * - Si contiene carpetas ya escaneadas, estas se sustituyen por la nueva: sus libros se
   *   conservan (con progreso y notas) y el siguiente escaneo los asigna a la nueva carpeta.
   */
  async addSelection(picked: PickedFolder, paths: string[]): Promise<AddSelectionResult> {
    const result: AddSelectionResult = { added: [], skipped: [], replaced: [] };
    for (const path of collapseSelection(paths)) {
      const dir = path ? resolveSubdirectory(picked.uri, path) : new Directory(picked.uri);
      const label = subfolderLabel(picked.label, path);
      if (!dir) {
        result.skipped.push(label);
        continue;
      }
      const roots = await this.list();
      const overlap = findOverlap(dir.uri, roots.map((r) => r.uri));
      if (overlap && overlap.kind !== 'contains') {
        result.skipped.push(label);
        continue;
      }
      for (const inner of roots.filter((r) => findOverlap(r.uri, [dir.uri])?.kind === 'inside')) {
        await this.detach(inner.id);
        result.replaced.push(inner.label);
      }
      result.added.push(await this.add(dir.uri, label));
    }
    return result;
  },

  async list(): Promise<LibraryRoot[]> {
    return db.select().from(libraryRoots).all();
  },

  /**
   * Quita la carpeta de la app: borra su registro y sus libros de la biblioteca (progreso,
   * notas y subrayados incluidos) y la caché local de esos libros.
   * NUNCA toca los archivos originales del almacenamiento: solo se borran datos de la app.
   */
  async remove(rootId: string): Promise<number> {
    const owned = await db.select().from(books).where(eq(books.rootId, rootId)).all();
    for (const book of owned) LibraryCache.purgeBook(book);
    await db.delete(books).where(eq(books.rootId, rootId));
    await db.delete(libraryRoots).where(eq(libraryRoots.id, rootId));
    return owned.length;
  },

  /** Quita solo el registro de la carpeta; sus libros quedan sin carpeta (para sustituirla). */
  async detach(rootId: string): Promise<void> {
    await db.delete(libraryRoots).where(eq(libraryRoots.id, rootId));
  },

  /** ¿Seguimos teniendo permiso de lectura sobre la carpeta? */
  isAccessible(root: LibraryRoot): boolean {
    try {
      const dir = new Directory(root.uri);
      if (!dir.exists) return false;
      dir.list();
      return true;
    } catch {
      return false;
    }
  },

  /** En iOS, registra Documents de la app como carpeta raíz permanente. */
  async ensurePlatformDefaults(): Promise<void> {
    if (Platform.OS !== 'ios') return;
    await this.add(Paths.document.uri, 'Lectora (app Archivos)');
  },

  /** ¿El usuario ha elegido ya alguna carpeta propia? (decide si mostrar onboarding) */
  async hasUserRoot(): Promise<boolean> {
    const roots = await this.list();
    return roots.some((r) => r.uri !== Paths.document.uri);
  },
};

export type AddSelectionResult = {
  added: LibraryRoot[];
  /** Ya escaneadas (o dentro de una escaneada), o que ya no existen. */
  skipped: string[];
  /** Carpetas escaneadas que quedaban dentro de una nueva y se sustituyeron. */
  replaced: string[];
};

/** Baja por los nombres de `path` desde la carpeta elegida. null si alguna ya no existe. */
function resolveSubdirectory(rootUri: string, path: string): Directory | null {
  let dir = new Directory(rootUri);
  for (const name of path.split('/').filter(Boolean)) {
    let next: Directory | undefined;
    try {
      next = dir.list().find((c): c is Directory => c instanceof Directory && c.name === name);
    } catch {
      return null;
    }
    if (!next) return null;
    dir = next;
  }
  return dir;
}

function labelFor(dir: Directory): string {
  // SAF: content://…/tree/primary%3ALibros%2FNovelas → "Libros/Novelas" → "Novelas"
  try {
    const decoded = decodeURIComponent(dir.uri);
    const tree = /\/tree\/[^:]*:(.*)$/.exec(decoded)?.[1];
    if (tree) return cleanDisplayText(tree.split('/').filter(Boolean).pop()) || 'Almacenamiento';
  } catch {
    // ignorado
  }
  return cleanDisplayText(dir.name) || 'Biblioteca';
}
