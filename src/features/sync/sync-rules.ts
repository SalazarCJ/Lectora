/**
 * Reglas puras de la sincronización (sin dependencias de React Native, testeables).
 *
 * Modelo: offline-first. SQLite es la fuente de verdad local; cada fila sincronizable lleva
 * `updated_at` (reloj del dispositivo que hizo el cambio) y `dirty` (pendiente de subir).
 * Conflictos: gana el `updated_at` mayor (last-write-wins). El servidor aplica la misma
 * regla con el trigger `lww_guard`, así que el resultado es igual se suba antes o después.
 */

/** Margen al pedir cambios: `now()` de Postgres es la hora de inicio de la transacción, y
 *  una transacción que empezó antes pero confirmó después podría quedar fuera del corte. */
export const PULL_OVERLAP_MS = 10_000;
export const PULL_PAGE_SIZE = 500;

/** ¿Se debe aplicar la versión remota sobre la local? */
export function shouldApplyRemote(
  local: { updatedAt: number } | null | undefined,
  remoteUpdatedAt: number,
): boolean {
  if (!local) return true;
  return remoteUpdatedAt > local.updatedAt;
}

/** Marca desde la que pedir cambios (ISO), con el margen de solapamiento. */
export function pullSince(watermark: string | null): string | null {
  if (!watermark) return null;
  const t = Date.parse(watermark);
  if (Number.isNaN(t)) return null;
  return new Date(t - PULL_OVERLAP_MS).toISOString();
}

/** Mayor `server_updated_at` de un lote (para avanzar la marca). */
export function maxServerTime(rows: { server_updated_at: string }[], current: string | null): string | null {
  let best = current;
  let bestT = current ? Date.parse(current) : -Infinity;
  for (const r of rows) {
    const t = Date.parse(r.server_updated_at);
    if (t > bestT) {
      bestT = t;
      best = r.server_updated_at;
    }
  }
  return best;
}

/** Reintentos tras un fallo de red: 15 s, 30 s, 1 min, 2 min… hasta 10 min. */
export function retryDelayMs(failures: number): number {
  return Math.min(10 * 60_000, 15_000 * 2 ** Math.max(0, failures - 1));
}

/** Ruta en el bucket privado `books`: `{user_id}/{huella}.{ext}`. */
export function storagePathFor(userId: string, fingerprint: string, fileName: string, format: string): string {
  const ext = (fileName.split('.').pop() ?? format).toLowerCase().replace(/[^a-z0-9]/g, '') || format;
  return `${userId}/${fingerprint.replace(/[^a-zA-Z0-9]/g, '_')}.${ext}`;
}

// --- Filas de Supabase ------------------------------------------------------------

export type CloudBook = {
  user_id: string;
  fingerprint: string;
  format: string;
  title: string;
  author: string | null;
  language: string | null;
  total_pages: number | null;
  file_size: number;
  file_name: string;
  status: 'unread' | 'reading' | 'finished';
  is_favorite: boolean;
  storage_path: string | null;
  added_at: number;
  updated_at: number;
  deleted_at: number | null;
  server_updated_at?: string;
};

export type CloudProgress = {
  user_id: string;
  book_fingerprint: string;
  current_page: number;
  total_pages: number | null;
  percentage: number;
  epub_cfi: string | null;
  chapter_href: string | null;
  last_read_at: number | null;
  device_id: string | null;
  updated_at: number;
  deleted_at: number | null;
  server_updated_at?: string;
};

export type CloudBookmark = {
  id: string;
  user_id: string;
  book_fingerprint: string;
  page: number | null;
  epub_cfi: string | null;
  label: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  server_updated_at?: string;
};

export type CloudHighlight = {
  id: string;
  user_id: string;
  book_fingerprint: string;
  epub_cfi_range: string | null;
  page: number | null;
  text: string | null;
  color: 'yellow' | 'green' | 'blue' | 'pink';
  note: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  server_updated_at?: string;
};

export type CloudSession = {
  id: string;
  user_id: string;
  book_fingerprint: string;
  started_at: number;
  ended_at: number;
  duration_ms: number;
  start_page: number | null;
  end_page: number | null;
  pages_read: number;
  device_id: string | null;
  server_updated_at?: string;
};

/** Postgres devuelve `bigint` como número o como texto según el tamaño: normalizar. */
export function num(v: number | string | null | undefined): number | null {
  if (v == null) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}
