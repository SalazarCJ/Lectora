import { eq } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';
import { Directory, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { db } from '@/db/client';
import { books, type LibraryRoot, libraryRoots } from '@/db/schema';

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
export const LibraryRootsService = {
  /** Abre el selector de carpetas. Devuelve null si el usuario cancela. */
  async pick(): Promise<LibraryRoot | null> {
    let dir: Directory;
    try {
      dir = await Directory.pickDirectoryAsync();
    } catch (e) {
      if (/cancel/i.test(String(e))) return null;
      throw e;
    }
    if (!dir?.uri) return null;
    return this.add(dir.uri, labelFor(dir));
  },

  async add(uri: string, label: string): Promise<LibraryRoot> {
    const existing = await db.select().from(libraryRoots).where(eq(libraryRoots.uri, uri)).get();
    if (existing) return existing;
    const root: LibraryRoot = { id: randomUUID(), uri, label, lastScanAt: null, createdAt: Date.now() };
    await db.insert(libraryRoots).values(root);
    return root;
  },

  async list(): Promise<LibraryRoot[]> {
    return db.select().from(libraryRoots).all();
  },

  /** Quita la carpeta; sus libros quedan marcados como no disponibles (se conserva el progreso). */
  async remove(rootId: string): Promise<void> {
    await db.update(books).set({ isMissing: true }).where(eq(books.rootId, rootId));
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

function labelFor(dir: Directory): string {
  // SAF: content://…/tree/primary%3ALibros%2FNovelas → "Libros/Novelas" → "Novelas"
  try {
    const decoded = decodeURIComponent(dir.uri);
    const tree = /\/tree\/[^:]*:(.*)$/.exec(decoded)?.[1];
    if (tree) return tree.split('/').filter(Boolean).pop() ?? (tree || 'Almacenamiento');
  } catch {
    // ignorado
  }
  return dir.name || 'Biblioteca';
}
