import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { type SleepOption, type SleepTimer, sleepTimerExpired, startSleepTimer } from '../services/ergonomics.ts';

/**
 * Temporizador de sueño del lector: por tiempo (15–60 min) o hasta el fin del capítulo.
 * Al vencer llama a `onExpire` una sola vez. No re-renderiza cada segundo: el tiempo
 * restante lo dibuja un componente aparte (<SleepCountdown>).
 *
 * El modo "fin de capítulo" se comprueba en `notifyChapter`, que la pantalla llama con
 * cada cambio de posición.
 */
export function useSleepTimer(onExpire: () => void) {
  const [timer, setTimer] = useState<SleepTimer | null>(null);
  const timerRef = useRef(timer);
  const onExpireRef = useRef(onExpire);
  useEffect(() => {
    timerRef.current = timer;
    onExpireRef.current = onExpire;
  });

  const expire = useCallback(() => {
    timerRef.current = null; // evita un segundo aviso antes del siguiente render
    setTimer(null);
    onExpireRef.current();
  }, []);

  // Por tiempo: un único setTimeout hasta el final (y comprobación al volver a primer plano,
  // porque en segundo plano los temporizadores de JS pueden retrasarse)
  useEffect(() => {
    if (timer?.kind !== 'time') return;
    const check = () => {
      if (sleepTimerExpired(timer, Date.now(), null)) expire();
    };
    const t = setTimeout(check, Math.max(0, timer.endsAt - Date.now()));
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => {
      clearTimeout(t);
      sub.remove();
    };
  }, [timer, expire]);

  // Fin de capítulo: vence cuando cambia el capítulo actual
  const notifyChapter = useCallback(
    (chapter: string | null) => {
      const t = timerRef.current;
      if (t?.kind === 'chapter' && sleepTimerExpired(t, Date.now(), chapter)) expire();
    },
    [expire],
  );

  const start = useCallback(
    (option: SleepOption, chapter: string | null) => setTimer(startSleepTimer(option, Date.now(), chapter)),
    [],
  );
  const cancel = useCallback(() => setTimer(null), []);

  return { timer, start, cancel, notifyChapter };
}
