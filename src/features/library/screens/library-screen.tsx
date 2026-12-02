import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { ChartColumn, Cloud, CloudOff, FolderPlus, Grid2x2, Grid3x3, SearchX } from 'lucide-react-native';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, useColorScheme, useWindowDimensions, View } from 'react-native';
import { useMMKVNumber, useMMKVString } from 'react-native-mmkv';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BookBackupService } from '@/features/sync/book-backup.service';
import { useSyncStatus } from '@/features/sync/sync-engine';
import { PrefKeys, prefs } from '@/lib/storage';

import { BookCard } from '../components/book-card.tsx';
import { FilterChips, SearchBar } from '../components/library-toolbar.tsx';
import { ScanBanner } from '../components/scan-banner.tsx';
import { useLibraryBooks } from '../hooks/use-library-books.ts';
import { startLibraryScan, useLibraryScan } from '../hooks/use-library-scan.ts';
import {
  countByFilter,
  LIBRARY_FILTERS,
  type LibraryFilter,
  type LibraryItem,
  readingStateOf,
  selectLibrary,
} from '../selectors/library-selectors.ts';
import { BookActions } from '../services/book-actions.ts';
import { LibraryRootsService } from '../services/library-roots.service.ts';

const H_PADDING = 20;
const GAP = 14;

/** Un escaneo automático por sesión para detectar libros nuevos; el resto es manual. */
let scannedThisSession = false;

export function LibraryScreen() {
  const dark = useColorScheme() === 'dark';
  const { width } = useWindowDimensions();
  const { data: items } = useLibraryBooks();
  const { progress, scanning, cancel } = useLibraryScan();

  const [columnsPref, setColumnsPref] = useMMKVNumber(PrefKeys.libraryColumns, prefs);
  const [filterPref, setFilterPref] = useMMKVString(PrefKeys.libraryFilter, prefs);
  const filter: LibraryFilter = LIBRARY_FILTERS.some((f) => f.key === filterPref)
    ? (filterPref as LibraryFilter)
    : 'all';

  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    if (!scannedThisSession) {
      scannedThisSession = true;
      startLibraryScan();
    }
  }, []);

  // Teléfonos: 2 o 3 columnas a elección del usuario. Tablets: según el ancho.
  const phoneColumns = columnsPref === 2 ? 2 : 3;
  const columns = width >= 1000 ? 6 : width >= 700 ? 4 : phoneColumns;
  const cardWidth = Math.floor((width - H_PADDING * 2 - GAP * (columns - 1)) / columns);

  const counts = useMemo(() => countByFilter(items), [items]);
  const visible = useMemo(() => selectLibrary(items, filter, deferredQuery), [items, filter, deferredQuery]);

  const sync = useSyncStatus();
  const signedIn = !!sync.userId;
  const [busy, setBusy] = useState<string | null>(null);

  async function runCloudTask(label: string, task: () => Promise<void>, done?: string) {
    setBusy(label);
    try {
      await task();
      if (done) Alert.alert(done);
    } catch (e) {
      Alert.alert('No se pudo completar', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const openBook = (item: LibraryItem) => {
    if (item.isMissing) {
      if (item.cloudBackup === 'synced' && signedIn) {
        Alert.alert('Libro en la nube', 'Este libro no está en el dispositivo, pero tienes una copia en la nube.', [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Descargar',
            onPress: () =>
              runCloudTask(`Descargando «${item.title}»…`, async () => {
                await BookBackupService.download(item.id);
                router.push({ pathname: '/reader/[bookId]', params: { bookId: item.id } });
              }),
          },
        ]);
        return;
      }
      Alert.alert(
        'Archivo no disponible',
        'Este libro no está en las carpetas de este dispositivo. Se conserva tu progreso por si vuelve.',
      );
      return;
    }
    router.push({ pathname: '/reader/[bookId]', params: { bookId: item.id } });
  };

  const showActions = (item: LibraryItem) => {
    const finished = readingStateOf(item) === 'finished';
    const cloudActions =
      signedIn && !busy
        ? item.cloudBackup === 'synced'
          ? [
              {
                text: 'Quitar copia de la nube',
                style: 'destructive' as const,
                onPress: () =>
                  runCloudTask('Quitando la copia…', () => BookBackupService.remove(item.id), 'Copia eliminada de la nube'),
              },
            ]
          : !item.isMissing && item.cloudBackup !== 'uploading'
            ? [
                {
                  text: 'Guardar copia en la nube',
                  onPress: () =>
                    runCloudTask(
                      `Subiendo «${item.title}»…`,
                      () => BookBackupService.upload(item.id),
                      'Copia guardada en la nube',
                    ),
                },
              ]
            : []
        : [];
    Alert.alert(item.title, item.author ?? undefined, [
      {
        text: item.isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos',
        onPress: () => BookActions.setFavorite(item.id, !item.isFavorite),
      },
      {
        text: finished ? 'Marcar como no leído' : 'Marcar como terminado',
        onPress: () => (finished ? BookActions.markUnread(item.id) : BookActions.markFinished(item.id)),
      },
      ...cloudActions,
      { text: 'Cancelar', style: 'cancel' },
    ]);
  };

  async function addFolder() {
    const root = await LibraryRootsService.pick();
    if (root) startLibraryScan();
  }

  const muted = dark ? '#9C978F' : '#6B6862';
  const showToolbar = items.length > 0;

  return (
    <SafeAreaView className="flex-1 bg-paper dark:bg-paper-dark" edges={['top', 'left', 'right']}>
      <View className="flex-row items-center justify-between px-5 pb-3 pt-2">
        <Text accessibilityRole="header" className="font-serif text-3xl font-semibold text-ink dark:text-ink-dark">
          Biblioteca
        </Text>
        <View className="flex-row">
          {width < 700 ? (
            <HeaderButton
              label={phoneColumns === 3 ? 'Ver en 2 columnas' : 'Ver en 3 columnas'}
              onPress={() => setColumnsPref(phoneColumns === 3 ? 2 : 3)}>
              {phoneColumns === 3 ? <Grid2x2 size={21} color={muted} /> : <Grid3x3 size={21} color={muted} />}
            </HeaderButton>
          ) : null}
          <HeaderButton label="Estadísticas de lectura" onPress={() => router.push('/stats')}>
            <ChartColumn size={21} color={muted} />
          </HeaderButton>
          {sync.phase !== 'disabled' ? (
            <HeaderButton label="Cuenta y sincronización" onPress={() => router.push('/account')}>
              {sync.phase === 'error' ? (
                <CloudOff size={21} color="#C0392B" />
              ) : (
                <Cloud size={21} color={signedIn ? '#B4532A' : muted} />
              )}
            </HeaderButton>
          ) : null}
          <HeaderButton label="Añadir carpeta" onPress={addFolder}>
            <FolderPlus size={21} color={muted} />
          </HeaderButton>
        </View>
      </View>

      {showToolbar ? (
        <View className="gap-3 pb-3">
          <SearchBar value={query} onChange={setQuery} dark={dark} />
          <FilterChips value={filter} counts={counts} onChange={setFilterPref} />
        </View>
      ) : null}

      {busy ? (
        <View className="mx-5 mb-3 flex-row items-center gap-3 rounded-xl bg-accent-soft px-4 py-3 dark:bg-accent/20">
          <ActivityIndicator size="small" color="#B4532A" />
          <Text numberOfLines={1} className="flex-1 text-sm text-ink dark:text-ink-dark">
            {busy}
          </Text>
        </View>
      ) : null}

      <View className={scanning || progress.unavailableRoots.length || progress.phase === 'error' ? 'pb-3' : ''}>
        <ScanBanner progress={progress} scanning={scanning} onCancel={cancel} onRepick={addFolder} />
      </View>

      <FlashList
        key={columns} // cambiar columnas obliga a recalcular el layout
        data={visible}
        numColumns={columns}
        keyExtractor={(i) => i.id}
        extraData={cardWidth}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: H_PADDING - GAP / 2, paddingBottom: 40, paddingTop: 4 }}
        refreshing={false}
        onRefresh={() => startLibraryScan()}
        renderItem={({ item }) => (
          <View style={{ paddingHorizontal: GAP / 2, paddingBottom: GAP + 8 }}>
            <BookCard item={item} width={cardWidth} dark={dark} onPress={openBook} onLongPress={showActions} />
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            scanning={scanning}
            hasBooks={items.length > 0}
            query={deferredQuery}
            filter={filter}
            muted={muted}
            onAddFolder={addFolder}
          />
        }
      />
    </SafeAreaView>
  );
}

function EmptyState({
  scanning,
  hasBooks,
  query,
  filter,
  muted,
  onAddFolder,
}: {
  scanning: boolean;
  hasBooks: boolean;
  query: string;
  filter: LibraryFilter;
  muted: string;
  onAddFolder: () => void;
}) {
  if (scanning && !hasBooks) return null; // el banner ya informa
  if (!hasBooks) {
    return (
      <View className="mt-20 items-center gap-4 px-10">
        <Text className="text-center text-base text-ink-muted">
          No hay libros en las carpetas elegidas. Copia ahí archivos PDF, EPUB, MOBI, CBZ o TXT y desliza hacia abajo
          para volver a buscar.
        </Text>
        <Pressable onPress={onAddFolder} className="rounded-xl bg-accent px-5 py-3 active:opacity-80">
          <Text className="font-semibold text-white">Elegir otra carpeta</Text>
        </Pressable>
      </View>
    );
  }
  const message = query.trim()
    ? `Nada coincide con «${query.trim()}».`
    : {
        all: 'No hay libros.',
        reading: 'No estás leyendo ningún libro ahora mismo.',
        unread: 'Has empezado todos tus libros.',
        finished: 'Aún no has terminado ningún libro.',
        favorites: 'Mantén pulsado un libro para añadirlo a favoritos.',
      }[filter];
  return (
    <View className="mt-20 items-center gap-3 px-10">
      <SearchX size={32} color={muted} />
      <Text className="text-center text-base text-ink-muted">{message}</Text>
    </View>
  );
}

function HeaderButton({ children, label, onPress }: { children: React.ReactNode; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      className="rounded-full p-2.5 active:bg-black/5 dark:active:bg-white/10">
      {children}
    </Pressable>
  );
}
