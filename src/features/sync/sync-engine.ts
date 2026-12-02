import { type RealtimeChannel, type Session } from '@supabase/supabase-js';
import { addDatabaseChangeListener } from 'expo-sqlite';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { getDeviceId } from '@/lib/device';
import { isCloudConfigured, supabase } from '@/lib/supabase';

import { CloudSyncService } from './cloud-sync.service.ts';
import { type CloudProgress, retryDelayMs } from './sync-rules.ts';

export type SyncPhase = 'disabled' | 'signedOut' | 'idle' | 'syncing' | 'error';

export type SyncStatus = {
  phase: SyncPhase;
  email: string | null;
  userId: string | null;
  lastSyncedAt: number | null;
  error: string | null;
};

const SYNCED_TABLES = new Set(['books', 'reading_progress', 'bookmarks', 'highlights', 'reading_sessions']);
/** Espera tras un cambio local antes de subirlo (agrupa ráfagas, p. ej. pasar páginas). */
const LOCAL_CHANGE_DEBOUNCE_MS = 5_000;

// --- Estado observable ----------------------------------------------------------

let status: SyncStatus = {
  phase: isCloudConfigured ? 'signedOut' : 'disabled',
  email: null,
  userId: null,
  lastSyncedAt: null,
  error: null,
};
const listeners = new Set<() => void>();

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l());
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
  );
}

export function getSyncStatus(): SyncStatus {
  return status;
}

// --- Motor ------------------------------------------------------------------------

let started = false;
let session: Session | null = null;
let running = false;
let rerun = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let failures = 0;
let channel: RealtimeChannel | null = null;

/**
 * Arranca la sincronización (una vez, desde el layout raíz). Sincroniza:
 *  - al iniciar sesión y al abrir la app,
 *  - al volver a primer plano,
 *  - unos segundos después de cada cambio local (progreso, notas, favoritos…),
 *  - y recibe el progreso de otros dispositivos al instante por Realtime.
 * Sin conexión no pasa nada: los cambios quedan marcados y se suben al reintentar.
 */
export function startSyncEngine() {
  if (started || !supabase) return;
  started = true;

  supabase.auth.onAuthStateChange((_event, next) => {
    const previousUser = session?.user.id ?? null;
    session = next;
    if (!next) {
      unsubscribeRealtime();
      setStatus({ phase: 'signedOut', email: null, userId: null, error: null });
      return;
    }
    setStatus({
      email: next.user.email ?? null,
      userId: next.user.id,
      phase: status.phase === 'signedOut' || status.phase === 'disabled' ? 'idle' : status.phase,
    });
    if (previousUser !== next.user.id) {
      subscribeRealtime(next.user.id);
      // Fuera del callback: Supabase recomienda no llamar a su API dentro de él
      setTimeout(() => requestSync(0), 0);
    }
  });

  AppState.addEventListener('change', (state) => {
    if (state === 'active') requestSync(0);
  });

  addDatabaseChangeListener(({ tableName }) => {
    if (!SYNCED_TABLES.has(tableName) || running) return;
    requestSync(LOCAL_CHANGE_DEBOUNCE_MS, { onlyIfPending: true });
  });
}

/** Pide una sincronización dentro de `delayMs` (las peticiones se agrupan). */
export function requestSync(delayMs = 0, { onlyIfPending = false } = {}) {
  if (!supabase || !session) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    if (onlyIfPending && !CloudSyncService.hasPendingChanges()) return;
    void runSync();
  }, delayMs);
}

/** Sincroniza ahora y espera el resultado (botón "Sincronizar ahora"). */
export async function syncNow(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  await runSync();
}

async function runSync(): Promise<void> {
  if (!supabase || !session) return;
  if (running) {
    rerun = true;
    return;
  }
  running = true;
  setStatus({ phase: 'syncing', error: null });
  try {
    await CloudSyncService.sync(supabase, session.user.id);
    failures = 0;
    setStatus({ phase: 'idle', lastSyncedAt: Date.now(), error: null });
  } catch (e) {
    failures++;
    const message = e instanceof Error ? e.message : String(e);
    console.warn('[sync] error', message);
    setStatus({ phase: 'error', error: humanError(message) });
    requestSync(retryDelayMs(failures));
  } finally {
    running = false;
    if (rerun) {
      rerun = false;
      requestSync(0);
    }
  }
}

function humanError(message: string): string {
  if (/network request failed|fetch failed|timed? ?out/i.test(message)) {
    return 'Sin conexión. Los cambios se guardan en el dispositivo y se subirán al reconectar.';
  }
  if (/could not find the table|schema cache|PGRST205/i.test(message)) {
    return 'Falta preparar la base de datos en Supabase (aplica supabase/migrations/0001_init.sql).';
  }
  if (/permission denied for table|42501/i.test(message)) {
    return 'Faltan permisos en Supabase (aplica supabase/migrations/0002_grants.sql).';
  }
  return message;
}

// --- Realtime: progreso de otros dispositivos ---------------------------------------

function subscribeRealtime(userId: string) {
  if (!supabase) return;
  unsubscribeRealtime();
  const myDevice = getDeviceId();
  channel = supabase
    .channel(`progress:${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'reading_progress', filter: `user_id=eq.${userId}` },
      (payload) => {
        const row = payload.new as CloudProgress | undefined;
        if (!row?.book_fingerprint || row.device_id === myDevice) return;
        try {
          CloudSyncService.applyRemoteProgress(row);
        } catch (e) {
          console.warn('[sync] realtime', e);
        }
      },
    )
    .subscribe();
}

function unsubscribeRealtime() {
  if (channel && supabase) supabase.removeChannel(channel);
  channel = null;
}
