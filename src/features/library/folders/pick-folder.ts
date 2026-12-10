import { router } from 'expo-router';
import { Alert } from 'react-native';

import { LibraryRootsService } from '../services/library-roots.service.ts';

/**
 * Abre el selector de carpetas del sistema y lleva a la pantalla de alcance, donde el
 * usuario decide si usa toda la carpeta o solo algunas subcarpetas.
 */
export async function pickFolderAndChooseScope(from: 'library' | 'onboarding' | 'folders' = 'library') {
  try {
    const picked = await LibraryRootsService.pickDirectory();
    if (!picked) return;
    router.push({ pathname: '/folders/add', params: { uri: picked.uri, label: picked.label, from } });
  } catch (e) {
    Alert.alert('No se pudo abrir la carpeta', e instanceof Error ? e.message : String(e));
  }
}
