import { router } from 'expo-router';
import { FolderOpen, Library } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { pickFolderAndChooseScope } from '@/features/library/folders/pick-folder';
import { startLibraryScan } from '@/features/library/hooks/use-library-scan';
import { LibraryRootsService } from '@/features/library/services/library-roots.service';

export default function Onboarding() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pickFolder() {
    setBusy(true);
    setError(null);
    try {
      // Después se elige el alcance: toda la carpeta o solo algunas subcarpetas
      await pickFolderAndChooseScope('onboarding');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function useAppFolder() {
    await LibraryRootsService.ensurePlatformDefaults();
    startLibraryScan();
    router.replace('/library');
  }

  return (
    <SafeAreaView className="flex-1 bg-paper dark:bg-paper-dark">
      <View className="flex-1 justify-center gap-8 px-8">
        <View className="h-16 w-16 items-center justify-center rounded-2xl bg-accent-soft">
          <Library size={32} color="#B4532A" />
        </View>

        <View className="gap-3">
          <Text className="font-serif text-4xl font-semibold text-ink dark:text-ink-dark">Tu biblioteca</Text>
          <Text className="text-base leading-6 text-ink-muted">
            Elige la carpeta donde guardas tus libros. Lectora buscará PDF, EPUB, MOBI, CBZ y TXT en ella y en
            sus subcarpetas, y extraerá las portadas automáticamente.
          </Text>
          <Text className="text-sm leading-5 text-ink-muted">
            Solo se pide acceso a esa carpeta. Tus archivos nunca se modifican.
          </Text>
        </View>

        <View className="gap-3">
          <Pressable
            onPress={pickFolder}
            disabled={busy}
            className="flex-row items-center justify-center gap-3 rounded-xl bg-accent px-6 py-4 active:opacity-80">
            {busy ? <ActivityIndicator color="#fff" /> : <FolderOpen size={20} color="#fff" />}
            <Text className="text-base font-semibold text-white">Elegir carpeta</Text>
          </Pressable>

          {Platform.OS === 'ios' ? (
            <Pressable onPress={useAppFolder} className="items-center rounded-xl px-6 py-3 active:opacity-60">
              <Text className="text-sm font-medium text-accent">
                Usar la carpeta «Lectora» de la app Archivos
              </Text>
            </Pressable>
          ) : null}

          {error ? <Text className="text-center text-sm text-red-700">{error}</Text> : null}
        </View>
      </View>
    </SafeAreaView>
  );
}
