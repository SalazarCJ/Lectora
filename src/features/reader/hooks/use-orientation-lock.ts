import { useEffect } from 'react';

import { type OrientationLockPref } from '../store/reader-prefs.ts';

type ScreenOrientationModule = typeof import('expo-screen-orientation');

let cached: ScreenOrientationModule | null | undefined;

/**
 * expo-screen-orientation se carga bajo demanda: si el dev build instalado es anterior a
 * esta dependencia, el módulo nativo no existe y el lector debe seguir funcionando
 * (simplemente sin bloqueo de orientación).
 */
function screenOrientation(): ScreenOrientationModule | null {
  if (cached !== undefined) return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = require('expo-screen-orientation') as ScreenOrientationModule;
  } catch {
    cached = null;
  }
  return cached;
}

export function isOrientationLockAvailable(): boolean {
  return screenOrientation() != null;
}

/** Bloquea la orientación mientras el lector está abierto; al salir se libera. */
export function useOrientationLock(pref: OrientationLockPref) {
  useEffect(() => {
    const mod = screenOrientation();
    if (!mod) return;
    const lock =
      pref === 'portrait'
        ? mod.OrientationLock.PORTRAIT_UP
        : pref === 'landscape'
          ? mod.OrientationLock.LANDSCAPE
          : null;
    (lock == null ? mod.unlockAsync() : mod.lockAsync(lock)).catch(() => undefined);
    return () => {
      mod.unlockAsync().catch(() => undefined);
    };
  }, [pref]);
}
