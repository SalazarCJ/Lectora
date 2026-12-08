import { addDatabaseChangeListener } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';

/**
 * Como `useLiveQuery` de Drizzle, pero vigilando VARIAS tablas: el `useLiveQuery` original
 * solo escucha la tabla del FROM, así que un JOIN con `reading_progress` no se refrescaría
 * al cambiar el progreso.
 *
 * Los cambios que llegan en ráfaga (p. ej. 200 libros insertados durante un escaneo) se
 * agrupan en una sola re-consulta cada `throttleMs`.
 *
 * Con `paused` (p. ej. la pantalla no está visible) no se re-consulta: los cambios solo se
 * anotan y se aplica una única re-consulta al reanudar. Así, mientras se lee, la biblioteca
 * que queda debajo no se recalcula en cada guardado de progreso.
 */
export function useLiveSelect<T>(
  run: () => Promise<T>,
  tables: string[],
  initial: T,
  { throttleMs = 150, deps = [] as unknown[], paused = false } = {},
): { data: T; error: Error | undefined } {
  const [data, setData] = useState<T>(initial);
  const [error, setError] = useState<Error>();
  const runRef = useRef(run);
  const stale = useRef(true);
  useEffect(() => {
    runRef.current = run;
  });

  // Consulta distinta (otras tablas u otras dependencias) = datos por recargar
  useEffect(() => {
    stale.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tables.join('|'), ...deps]);

  useEffect(() => {
    const watched = new Set(tables);
    if (paused) {
      const sub = addDatabaseChangeListener(({ tableName }) => {
        if (watched.has(tableName)) stale.current = true;
      });
      return () => sub.remove();
    }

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
      stale.current = false;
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

    if (stale.current) refresh();
    const sub = addDatabaseChangeListener(({ tableName }) => {
      if (watched.has(tableName)) schedule();
    });

    return () => {
      cancelled = true;
      // Un cambio aún sin aplicar se recupera al reanudar
      if (timer || inFlight) stale.current = true;
      if (timer) clearTimeout(timer);
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tables.join('|'), throttleMs, paused, ...deps]);

  return { data, error };
}
