import * as Brightness from 'expo-brightness';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { useReaderBrightnessPref } from '../store/reader-prefs.ts';

/**
 * Brillo independiente del lector. Solo afecta mientras el lector está abierto y en
 * primer plano; al salir se restaura el brillo anterior.
 *  - Android: brillo de la ventana (no toca el ajuste del sistema, no pide permisos).
 *  - iOS: brillo de pantalla; se guarda el valor original y se repone al salir.
 */
export function useReaderBrightness() {
  const [value, setValue] = useReaderBrightnessPref();
  const original = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    Brightness.getBrightnessAsync()
      .then((b) => {
        if (!cancelled && original.current == null) original.current = b;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (value == null) {
      restore(original.current);
      return;
    }
    Brightness.setBrightnessAsync(value).catch(() => undefined);
  }, [value]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (value != null) Brightness.setBrightnessAsync(value).catch(() => undefined);
      } else {
        restore(original.current);
      }
    });
    return () => {
      sub.remove();
      restore(original.current);
    };
  }, [value]);

  return { brightness: value ?? null, setBrightness: (v: number | null) => setValue(v ?? undefined) };
}

function restore(original: number | null) {
  if (Platform.OS === 'android') {
    Brightness.restoreSystemBrightnessAsync().catch(() => undefined);
  } else if (original != null) {
    Brightness.setBrightnessAsync(original).catch(() => undefined);
  }
}
