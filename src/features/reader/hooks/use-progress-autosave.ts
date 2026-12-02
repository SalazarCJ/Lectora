import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { MIN_SESSION_MS, type ReaderPosition, sessionPagesRead } from '../services/progress-math.ts';
import { ProgressStore } from '../services/progress-store.ts';

const DEBOUNCE_MS = 1500;

/**
 * Auto-guardado del progreso + registro de sesiones de lectura.
 *
 * `report(pos)` se llama en cada cambio de página:
 *   1. MMKV al instante (a prueba de cierres forzosos).
 *   2. SQLite tras 1,5 s sin cambios (debounce).
 *   3. SQLite inmediato al pasar a segundo plano / inactivo o al salir del lector.
 * Las sesiones (para estadísticas) se abren al entrar o volver a primer plano y se
 * cierran al salir o pasar a segundo plano.
 */
export function useProgressAutosave(bookId: string) {
  const pending = useRef<ReaderPosition | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef<ReaderPosition | null>(null);
  const session = useRef<{ startedAt: number; startPage: number; maxPage: number } | null>(null);

  const flush = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const pos = pending.current;
    pending.current = null;
    if (pos) {
      ProgressStore.persist(bookId, pos).catch((e) => console.warn('[autosave]', e));
    }
  }, [bookId]);

  const startSession = useCallback(() => {
    const page = last.current?.page ?? 1;
    session.current = { startedAt: Date.now(), startPage: page, maxPage: page };
  }, []);

  const endSession = useCallback(() => {
    const s = session.current;
    session.current = null;
    if (!s) return;
    const endedAt = Date.now();
    if (endedAt - s.startedAt < MIN_SESSION_MS) return;
    const endPage = last.current?.page ?? s.startPage;
    ProgressStore.recordSession({
      bookId,
      startedAt: s.startedAt,
      endedAt,
      startPage: s.startPage,
      endPage,
      pagesRead: sessionPagesRead(s.startPage, s.maxPage),
    }).catch((e) => console.warn('[session]', e));
  }, [bookId]);

  const report = useCallback(
    (pos: ReaderPosition) => {
      last.current = pos;
      if (!session.current) startSession();
      else session.current.maxPage = Math.max(session.current.maxPage, pos.page);

      ProgressStore.writeHot(bookId, pos);
      pending.current = pos;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, DEBOUNCE_MS);
    },
    [bookId, flush, startSession],
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (!session.current) startSession();
      } else {
        // 'background' o 'inactive' (centro de control, llamada entrante…)
        flush();
        endSession();
      }
    });
    return () => {
      sub.remove();
      flush();
      endSession();
    };
  }, [flush, endSession, startSession]);

  return { report, flush };
}
