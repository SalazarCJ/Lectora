import { randomUUID } from 'expo-crypto';

import { prefs } from './storage';

const KEY = 'device.id';

/** Identificador estable de esta instalación (para saber qué dispositivo guardó el progreso). */
export function getDeviceId(): string {
  let id = prefs.getString(KEY);
  if (!id) {
    id = randomUUID();
    prefs.set(KEY, id);
  }
  return id;
}
