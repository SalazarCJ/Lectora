import { FlashList } from '@shopify/flash-list';
import { router, useFocusEffect } from 'expo-router';
import { ChartColumn, FolderTree, Grid2x2, Grid3x3, SearchX, TriangleExclamationPoint } from 'lucide-react-native';
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, Text, useColorScheme, useWindowDimensions, View } from 'react-native';
import { useMMKVNumber, useMMKVString } from 'react-native-mmkv';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PrefKeys, prefs } from '@/lib/storage';

import { BookActionsSheet } from '../components/book-actions-sheet.tsx';
import { BookCard } from '../components/book-card.tsx';
import { BookPreviewSheet } from '../components/book-preview-sheet.tsx';
import { FilterChips, SearchBar } from '../components/library-toolbar.tsx';
import { ScanBanner } from '../components/scan-banner.tsx';
import { pickFolderAndChooseScope } from '../folders/pick-folder.ts';
import { type BookMenuActionId } from '../selectors/book-menu.ts';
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
import { BookFiles } from '../services/book-files.service.ts';

const H_PADDING = 20;
const GAP = 14;

/** Un escaneo automático por sesión para detectar libros nuevos; el resto es manual. */
let scannedThisSession = false;
/** Comprobación ligera de archivos (¿siguen en disco?) al volver a la biblioteca. */
const VERIFY_EVERY_MS = 60_000;
let lastVerifyAt = 0;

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
      lastVerifyAt = Date.now(); // el escaneo ya comprueba los archivos
      startLibraryScan();
    }
  }, []);

  // Al volver a la biblioteca (p. ej. tras borrar o mover archivos con otra app)
  useFocusEffect(
    useCallback(() => {
      if (scanning || Date.now() - lastVerifyAt < VERIFY_EVERY_MS) return;
      lastVerifyAt = Date.now();
      BookFiles.verifyAll().catch(() => undefined);
    }, [scanning]),
  );

  // Teléfonos: 2 o 3 columnas a elección del usuario. Tablets: según el ancho.
  const phoneColumns = columnsPref === 2 ? 2 : 3;
  const columns = width >= 1000 ? 6 : width >= 700 ? 4 : phoneColumns;
  const cardWidth = Math.floor((width - H_PADDING * 2 - GAP * (columns - 1)) / columns);

  const counts = useMemo(() => countByFilter(items), [items]);
  const visible = useMemo(() => selectLibrary(items, filter, deferredQuery), [items, filter, deferredQuery]);

  // Toque = vista previa (página y porcentaje); desde ahí se abre el lector.
  // Se guarda el id para que la vista previa muestre los datos en vivo.
  const [previewId, setPreviewId] = useState<string | null>(null);
  const preview = useMemo(() => items.find((i) => i.id === previewId) ?? null, [items, previewId]);

  const openPreview = useCallback((item: LibraryItem) => setPreviewId(item.id), []);
  const closePreview = useCallback(() => setPreviewId(null), []);
  const readBook = useCallback(async (item: LibraryItem) => {
    // Antes de abrir: ¿sigue el archivo ahí? Si no, se marca y no se abre un visor roto
    if (!(await BookFiles.verifyOne(item.id))) {
      Alert.alert(
        'Archivo eliminado',
        `«${item.title}» ya no está en su carpeta: se movió o se eliminó del teléfono. Tu progreso se conserva por si vuelve.`,
        [
          { text: 'Ver carpetas', onPress: () => (setPreviewId(null), router.push('/folders')) },
          { text: 'Aceptar', style: 'cancel' },
        ],
      );
      return;
    }
    setPreviewId(null);
    router.push({ pathname: '/reader/[bookId]', params: { bookId: item.id } });
  }, []);

  // Al abrir la vista previa también se comprueba (el botón "Leer" se cambia por el aviso)
  useEffect(() => {
    if (previewId) BookFiles.verifyOne(previewId).catch(() => undefined);
  }, [previewId]);

  // Menú contextual (mantener pulsado). Cerrarlo no cambia nada: solo las acciones elegidas.
  const [menuId, setMenuId] = useState<string | null>(null);
  const menuItem = useMemo(() => items.find((i) => i.id === menuId) ?? null, [items, menuId]);
  const showActions = useCallback((item: LibraryItem) => setMenuId(item.id), []);
  const closeMenu = useCallback(() => setMenuId(null), []);

  const onMenuAction = useCallback(
    (id: BookMenuActionId, item: LibraryItem) => {
      switch (id) {
        case 'open':
          readBook(item);
          break;
        case 'details':
          // Se espera a que se cierre el menú antes de abrir la otra hoja
          setTimeout(() => setPreviewId(item.id), 280);
          break;
        case 'favorite':
          BookActions.setFavorite(item.id, !item.isFavorite);
          break;
        case 'finished':
          if (readingStateOf(item) === 'finished') BookActions.markUnread(item.id);
          else BookActions.markFinished(item.id);
          break;
        case 'folder':
          router.push({ pathname: '/folders', params: { expand: item.rootId ?? '' } });
          break;
        case 'hide':
          setTimeout(() => confirmHide(item), 280);
          break;
      }
    },
    [readBook],
  );

  function addFolder() {
    pickFolderAndChooseScope('library');
  }

  const missingCount = useMemo(() => items.filter((i) => i.isMissing).length, [items]);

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
          <HeaderButton label="Carpetas escaneadas" onPress={() => router.push('/folders')}>
            <FolderTree size={21} color={muted} />
          </HeaderButton>
        </View>
      </View>

      {showToolbar ? (
        <View className="gap-3 pb-3">
          <SearchBar value={query} onChange={setQuery} dark={dark} />
          <FilterChips value={filter} counts={counts} onChange={setFilterPref} />
        </View>
      ) : null}

      <View className={scanning || progress.unavailableRoots.length || progress.phase === 'error' ? 'pb-3' : ''}>
        <ScanBanner progress={progress} scanning={scanning} onCancel={cancel} onRepick={() => router.push('/folders')} />
      </View>

      {missingCount > 0 && !scanning ? (
        <Pressable
          onPress={() => router.push('/folders')}
          accessibilityRole="button"
          className="mx-5 mb-3 flex-row items-center gap-2 rounded-xl bg-red-50 p-3 active:opacity-80 dark:bg-red-950/40">
          <TriangleExclamationPoint size={18} color="#B42318" />
          <Text className="flex-1 text-sm text-red-900 dark:text-red-200">
            {missingCount === 1
              ? '1 libro se movió o se eliminó del teléfono.'
              : `${missingCount} libros se movieron o se eliminaron del teléfono.`}{' '}
            <Text className="font-semibold">Ver</Text>
          </Text>
        </Pressable>
      ) : null}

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
            <BookCard item={item} width={cardWidth} onPress={openPreview} onLongPress={showActions} />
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

      <BookPreviewSheet item={preview} dark={dark} onRead={readBook} onClose={closePreview} />
      <BookActionsSheet item={menuItem} dark={dark} onAction={onMenuAction} onClose={closeMenu} />
    </SafeAreaView>
  );
}

function confirmHide(item: LibraryItem) {
  Alert.alert(
    `¿Ocultar «${item.title}»?`,
    'Dejará de verse en la biblioteca. El archivo sigue en tu teléfono y tu progreso se guarda: puedes volver a mostrarlo desde Carpetas escaneadas.',
    [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Ocultar', onPress: () => BookActions.hide(item.id) },
    ],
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
        comics:
          'No hay cómics ni carpetas de imágenes. Añade una carpeta con archivos CBZ, CBR, ZIP, RAR o con imágenes (JPG, PNG, WebP…).',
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
