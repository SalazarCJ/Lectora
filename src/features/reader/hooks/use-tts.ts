import * as Speech from 'expo-speech';
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';

import { type ReaderEngineHandle } from '../engines/types.ts';
import { chunkForSpeech } from '../services/reader-tools.ts';
import { useSpeechRate } from '../store/reader-prefs.ts';

export type TtsState = 'idle' | 'loading' | 'speaking' | 'paused';

/**
 * Lectura en voz alta con expo-speech. Pide texto al motor por bloques (página en TXT,
 * capítulo en EPUB), lo trocea en fragmentos que el sistema acepta y los encadena; al
 * acabar un bloque, el motor avanza la vista al siguiente.
 *
 * Pausa: Android no admite pause/resume en su TTS, así que "pausar" detiene y "reanudar"
 * vuelve a empezar el fragmento actual (una o dos frases).
 */
export function useTts(engine: RefObject<ReaderEngineHandle | null>, language?: string | null) {
  const [state, setState] = useState<TtsState>('idle');
  const [rate, setRate] = useSpeechRate();
  const queue = useRef<string[]>([]);
  const index = useRef(0);
  const session = useRef(0); // invalida callbacks de lecturas anteriores
  const rateRef = useRef(rate);
  useEffect(() => {
    rateRef.current = rate;
  }, [rate]);


  // Referencia a sí misma para encadenar fragmentos desde los callbacks de Speech
  const speakRef = useRef<(mySession: number) => void>(() => undefined);

  const speakCurrent = useCallback(
    (mySession: number) => {
      const text = queue.current[index.current];
      if (text == null) {
        // Fin del bloque: pedir el siguiente
        setState('loading');
        engine.current?.nextSpeech?.().then((next) => {
          if (session.current !== mySession) return;
          const chunks = next ? chunkForSpeech(next, maxLength()) : [];
          if (!chunks.length) {
            setState('idle');
            return;
          }
          queue.current = chunks;
          index.current = 0;
          speakRef.current(mySession);
        });
        return;
      }
      setState('speaking');
      Speech.speak(text, {
        rate: rateRef.current,
        language: language ?? undefined,
        onDone: () => {
          if (session.current !== mySession) return;
          index.current += 1;
          speakRef.current(mySession);
        },
        onError: () => {
          if (session.current === mySession) setState('idle');
        },
      });
    },
    [engine, language],
  );
  useEffect(() => {
    speakRef.current = speakCurrent;
  }, [speakCurrent]);

  const start = useCallback(async () => {
    const mySession = ++session.current;
    await Speech.stop();
    setState('loading');
    const text = await engine.current?.startSpeech?.();
    if (session.current !== mySession) return;
    queue.current = text ? chunkForSpeech(text, maxLength()) : [];
    index.current = 0;
    // Si el bloque está vacío (p. ej. una ilustración), speakCurrent pide el siguiente
    speakCurrent(mySession);
  }, [engine, speakCurrent]);

  const pause = useCallback(() => {
    session.current++;
    Speech.stop();
    setState('paused');
  }, []);

  const resume = useCallback(() => {
    const mySession = ++session.current;
    speakCurrent(mySession);
  }, [speakCurrent]);

  const stop = useCallback(() => {
    session.current++;
    Speech.stop();
    queue.current = [];
    setState('idle');
  }, []);

  const changeRate = useCallback(
    (r: number) => {
      setRate(r);
      rateRef.current = r;
      // Aplicar ya: reiniciar el fragmento actual con la nueva velocidad
      if (state === 'speaking') {
        const mySession = ++session.current;
        Speech.stop().then(() => speakCurrent(mySession));
      }
    },
    [setRate, speakCurrent, state],
  );

  useEffect(() => () => {
    session.current++;
    Speech.stop();
  }, []);

  return { state, rate, start, pause, resume, stop, changeRate };
}

function maxLength() {
  // Margen de seguridad sobre el límite del sistema (Android ~4000)
  return Math.min(3000, Math.max(500, (Speech.maxSpeechInputLength || 4000) - 200));
}
