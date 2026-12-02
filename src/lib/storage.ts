import { createMMKV } from 'react-native-mmkv';

/** Preferencias de UI (síncronas, instantáneas). Los datos de libros viven en SQLite. */
export const prefs = createMMKV({ id: 'lectora-prefs' });

export const PrefKeys = {
  libraryColumns: 'library.columns',
  libraryFilter: 'library.filter',
} as const;
