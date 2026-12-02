import { addDatabaseChangeListener } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';

/**
 * Como `useLiveQuery` de Drizzle, pero vigilando VARIAS tablas: el `useLiveQuery` original
 * solo escucha la tabla del FROM, así que un JOIN con `reading_progress` no se refrescaría
 * al cambiar el progreso.
 *
 * Los cambios que llegan en ráfaga (p. ej. 200 libros insertados durante un escaneo) se
 * agrupan en una sola re-consulta cada `throttleMs`.
 */
export function useLiveSelect<T>(
  run: () => Promise<T>,
  tables: string[],
  initial: T,
  { throttleMs = 150, deps = [] as unknown[] } = {},
): { data: T; error: Error | undefined } {
  const [data, setData] = useState<T>(initial);
  const [error, setError] = useState<Error>();
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let again = false;

    const refresh = async () => {
      if (inFlight) {
        again = true;
        return;
      }
      inFlight = true;
      try {
        const result = await runRef.current();
        if (!cancelled) {
          setData(result);
          setError(undefined);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e : new Error(String(e)));
      } finally {
        inFlight = false;
        if (again && !cancelled) {
          again = false;
          schedule();
        }
      }
    };

    const schedule = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        refresh();
      }, throttleMs);
    };

    refresh();
    const watched = new Set(tables);
    const sub = addDatabaseChangeListener(({ tableName }) => {
      if (watched.has(tableName)) schedule();
    });

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tables.join('|'), throttleMs, ...deps]);

  return { data, error };
}
