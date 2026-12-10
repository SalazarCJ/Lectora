import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FileX,
  FolderPlus,
  FolderX,
  RefreshCw,
  Trash,
  TriangleExclamationPoint,
} from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, SectionList, Text, useColorScheme, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/components/screen-header';
import { db } from '@/db/client';
import { books, libraryRoots } from '@/db/schema';
import { useLiveSelect } from '@/db/use-live-select';

import { ScanBanner } from '../components/scan-banner.tsx';
import { startLibraryScan, useLibraryScan } from '../hooks/use-library-scan.ts';
import { displayTextOr } from '../parsers/display-text.ts';
import { formatLabel } from '../parsers/formats.ts';
import { BookActions } from '../services/book-actions.ts';
import { BookFiles } from '../services/book-files.service.ts';
import { LibraryRootsService } from '../services/library-roots.service.ts';
import {
  type FolderBook,
  type FolderRootInfo,
  type FolderSection,
  missingBooks,
  ORPHANS_KEY,
  parentPathOf,
  summarizeFolders,
} from './folder-summary.ts';
import { pickFolderAndChooseScope } from './pick-folder.ts';

const ACCENT = '#B4532A';
const DANGER = '#B42318';
const MISSING_PREVIEW = 5;

type Data = { roots: FolderRootInfo[]; books: FolderBook[] };
const EMPTY: Data = { roots: [], books: [] };

async function loadFolders(): Promise<Data> {
  const roots = await db
    .select({ id: libraryRoots.id, uri: libraryRoots.uri, label: libraryRoots.label, lastScanAt: libraryRoots.lastScanAt })
    .from(libraryRoots)
    .all();
  const rows = await db
    .select({
      id: books.id,
      title: books.title,
      author: books.author,
      fileName: books.fileName,
      relativePath: books.relativePath,
      format: books.format,
      rootId: books.rootId,
      isMissing: books.isMissing,
      isHidden: books.isHidden,
      missingSince: books.missingSince,
      deletedAt: books.deletedAt,
    })
    .from(books)
    .all();
  return {
    roots,
    books: rows
      .filter((b) => b.deletedAt == null)
      .map(({ deletedAt: _d, ...b }) => ({ ...b, title: displayTextOr(b.title, b.fileName) })),
  };
}

/**
 * "Carpetas escaneadas": qué carpetas lee la app y qué documentos tiene cada una.
 * - Quitar una carpeta de la app (sin borrar nada del teléfono).
 * - Ocultar / volver a mostrar documentos sueltos.
 * - Aviso de documentos movidos o eliminados del almacenamiento (se comprueban al entrar).
 */
export function ScannedFoldersScreen() {
  const dark = useColorScheme() === 'dark';
  const muted = dark ? '#9C978F' : '#6B6862';
  const { data } = useLiveSelect(loadFolders, ['books', 'library_roots'], EMPTY);
  const { progress, scanning, cancel } = useLibraryScan();

  // "Ver en su carpeta" (menú de un libro) llega con la carpeta ya desplegada
  const { expand } = useLocalSearchParams<{ expand?: string }>();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(expand ? [expand] : []));
  const [verifying, setVerifying] = useState(false);
  const [unreachable, setUnreachable] = useState<Set<string>>(() => new Set());

  // Al entrar: comprobar en disco que cada documento sigue donde estaba
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setVerifying(true);
      LibraryRootsService.list()
        .then((roots) => {
          if (active) setUnreachable(new Set(roots.filter((r) => !LibraryRootsService.isAccessible(r)).map((r) => r.id)));
          return BookFiles.verifyAll();
        })
        .then((result) => {
          if (!active || !result.newlyMissing.length) return;
          const n = result.newlyMissing.length;
          Alert.alert(
            n === 1 ? 'Un documento ya no está' : `${n} documentos ya no están`,
            `${result.newlyMissing
              .slice(0, MISSING_PREVIEW)
              .map((b) => `• ${displayTextOr(b.title, 'Sin título')}`)
              .join('\n')}${n > MISSING_PREVIEW ? `\n… y ${n - MISSING_PREVIEW} más` : ''}\n\n` +
              'Se movieron o se eliminaron del almacenamiento. Aparecen como «Archivo eliminado» y no se pueden abrir.',
          );
        })
        .catch((e) => console.warn(`[folders] verificación: ${String(e)}`))
        .finally(() => active && setVerifying(false));
      return () => {
        active = false;
      };
    }, []),
  );

  const sections = useMemo(() => summarizeFolders(data.roots, data.books), [data]);
  const missing = useMemo(() => missingBooks(data.books), [data.books]);
  const listSections = useMemo(
    () => sections.map((s) => ({ ...s, data: expanded.has(s.key) ? s.books : [] })),
    [sections, expanded],
  );

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  function confirmRemoveFolder(section: FolderSection) {
    if (!section.root) return;
    const root = section.root;
    const n = section.total;
    Alert.alert(
      `¿Quitar «${root.label}» de Lectora?`,
      `${n ? `Sus ${n} ${n === 1 ? 'libro' : 'libros'} saldrán de tu biblioteca, junto con el progreso, las notas y los subrayados guardados en la app.\n\n` : ''}` +
        'Los archivos de tu teléfono NO se borran: siguen en su carpeta y puedes volver a añadirla cuando quieras.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Quitar carpeta',
          style: 'destructive',
          onPress: () => LibraryRootsService.remove(root.id).catch((e) => Alert.alert('Error', String(e))),
        },
      ],
    );
  }

  function confirmRemoveBooks(list: FolderBook[]) {
    if (!list.length) return;
    const one = list.length === 1;
    Alert.alert(
      one ? `¿Quitar «${list[0].title}» de Lectora?` : `¿Quitar ${list.length} documentos de Lectora?`,
      'Se borran de la app su progreso, notas y portada guardada. No se borra ningún archivo del teléfono: si el documento vuelve a aparecer en una carpeta escaneada, se añadirá de nuevo como nuevo.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Quitar',
          style: 'destructive',
          onPress: () => BookActions.removeFromApp(list.map((b) => b.id)).catch((e) => Alert.alert('Error', String(e))),
        },
      ],
    );
  }

  function rescan() {
    startLibraryScan();
  }

  return (
    <SafeAreaView className="flex-1 bg-paper dark:bg-paper-dark" edges={['top', 'left', 'right']}>
      <View className="flex-row items-center justify-between pr-3">
        <View className="flex-1">
          <ScreenHeader title="Carpetas escaneadas" />
        </View>
        <IconButton label="Volver a escanear" onPress={rescan} disabled={scanning}>
          <RefreshCw size={21} color={muted} />
        </IconButton>
        <IconButton label="Añadir carpeta" onPress={() => pickFolderAndChooseScope('folders')}>
          <FolderPlus size={21} color={muted} />
        </IconButton>
      </View>

      <SectionList
        sections={listSections}
        keyExtractor={(b) => b.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingBottom: 40 }}
        ListHeaderComponent={
          <View className="gap-3 pb-2">
            <ScanBanner progress={progress} scanning={scanning} onCancel={cancel} onRepick={() => pickFolderAndChooseScope('folders')} />
            {verifying ? (
              <View className="mx-5 flex-row items-center gap-2">
                <ActivityIndicator size="small" color={ACCENT} />
                <Text className="text-[13px] text-ink-muted">Comprobando que los documentos siguen en su sitio…</Text>
              </View>
            ) : null}
            {missing.length ? (
              <MissingNotice
                books={missing}
                onRescan={rescan}
                onRemoveAll={() => confirmRemoveBooks(missing)}
                scanning={scanning}
              />
            ) : null}
            <Text className="mx-5 text-[13px] leading-[19px] text-ink-muted">
              Quitar una carpeta u ocultar un documento solo afecta a Lectora: tus archivos nunca se borran del
              teléfono.
            </Text>
          </View>
        }
        renderSectionHeader={({ section }) => (
          <FolderCard
            section={section}
            open={expanded.has(section.key)}
            unreachable={!!section.root && unreachable.has(section.root.id)}
            muted={muted}
            onToggle={() => toggle(section.key)}
            onRemove={() => confirmRemoveFolder(section)}
            onRepick={() => pickFolderAndChooseScope('folders')}
          />
        )}
        renderItem={({ item }) => (
          <BookRow
            book={item}
            muted={muted}
            onHide={() => BookActions.hide(item.id)}
            onShow={() => BookActions.unhide(item.id)}
            onRemove={() => confirmRemoveBooks([item])}
          />
        )}
        ListEmptyComponent={
          <View className="mt-16 items-center gap-4 px-10">
            <Text className="text-center text-base text-ink-muted">Todavía no has añadido ninguna carpeta.</Text>
            <Pressable
              onPress={() => pickFolderAndChooseScope('folders')}
              className="rounded-xl bg-accent px-5 py-3 active:opacity-80">
              <Text className="font-semibold text-white">Elegir carpeta</Text>
            </Pressable>
          </View>
        }
      />
    </SafeAreaView>
  );
}

function MissingNotice({
  books: list,
  scanning,
  onRescan,
  onRemoveAll,
}: {
  books: FolderBook[];
  scanning: boolean;
  onRescan: () => void;
  onRemoveAll: () => void;
}) {
  const n = list.length;
  return (
    <View className="mx-5 gap-2 rounded-xl bg-red-50 p-3 dark:bg-red-950/40" accessibilityLiveRegion="polite">
      <View className="flex-row items-center gap-2">
        <TriangleExclamationPoint size={18} color={DANGER} />
        <Text className="flex-1 text-[15px] font-semibold text-red-900 dark:text-red-200">
          {n === 1 ? '1 documento movido o eliminado' : `${n} documentos movidos o eliminados`}
        </Text>
      </View>
      {list.slice(0, MISSING_PREVIEW).map((b) => (
        <Text key={b.id} numberOfLines={1} className="text-[13px] text-red-900 dark:text-red-200">
          • {b.title}
        </Text>
      ))}
      {n > MISSING_PREVIEW ? (
        <Text className="text-[13px] text-red-900 dark:text-red-200">… y {n - MISSING_PREVIEW} más</Text>
      ) : null}
      <Text className="text-[13px] leading-[18px] text-red-900/80 dark:text-red-200/80">
        Ya no están en su carpeta del teléfono y no se pueden abrir. Si solo los moviste a otra carpeta escaneada,
        vuelve a escanear: se recuperan con tu progreso.
      </Text>
      <View className="flex-row gap-2 pt-1">
        <Pressable
          onPress={onRescan}
          disabled={scanning}
          accessibilityRole="button"
          className="rounded-lg bg-white/70 px-3 py-2 active:opacity-70 dark:bg-white/10">
          <Text className="text-[13px] font-semibold text-red-900 dark:text-red-100">Volver a escanear</Text>
        </Pressable>
        <Pressable
          onPress={onRemoveAll}
          accessibilityRole="button"
          className="rounded-lg bg-white/70 px-3 py-2 active:opacity-70 dark:bg-white/10">
          <Text className="text-[13px] font-semibold text-red-900 dark:text-red-100">Quitarlos de la app</Text>
        </Pressable>
      </View>
    </View>
  );
}

function FolderCard({
  section,
  open,
  unreachable,
  muted,
  onToggle,
  onRemove,
  onRepick,
}: {
  section: FolderSection;
  open: boolean;
  unreachable: boolean;
  muted: string;
  onToggle: () => void;
  onRemove: () => void;
  onRepick: () => void;
}) {
  const Chevron = open ? ChevronDown : ChevronRight;
  const parts = [
    `${section.total} ${section.total === 1 ? 'documento' : 'documentos'}`,
    section.hidden ? `${section.hidden} ${section.hidden === 1 ? 'oculto' : 'ocultos'}` : null,
    section.missing ? `${section.missing} ${section.missing === 1 ? 'eliminado' : 'eliminados'}` : null,
  ].filter(Boolean);
  const lastScan = section.root?.lastScanAt ? new Date(section.root.lastScanAt).toLocaleDateString('es') : null;

  return (
    <View className="mx-5 mt-3 overflow-hidden rounded-2xl bg-black/[0.035] dark:bg-white/[0.06]">
      <View className="flex-row items-center">
        <Pressable
          onPress={onToggle}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${section.label}, ${parts.join(', ')}`}
          className="flex-1 flex-row items-center gap-3 py-3.5 pl-3 active:opacity-70">
          <Chevron size={20} color={muted} />
          <View className="flex-1">
            <Text numberOfLines={2} className="text-[15px] font-semibold text-ink dark:text-ink-dark">
              {section.label}
            </Text>
            <Text className="text-xs text-ink-muted">
              {parts.join(' · ')}
              {lastScan ? ` · escaneada el ${lastScan}` : ''}
            </Text>
          </View>
        </Pressable>
        {section.root ? (
          <IconButton label={`Quitar ${section.label} de la app`} onPress={onRemove}>
            <Trash size={19} color={DANGER} />
          </IconButton>
        ) : null}
      </View>

      {unreachable ? (
        <Pressable onPress={onRepick} accessibilityRole="button" className="flex-row items-center gap-2 bg-amber-100 px-3 py-2">
          <FolderX size={16} color="#92400E" />
          <Text className="flex-1 text-[13px] text-amber-900">Sin acceso a esta carpeta. Toca para volver a elegirla.</Text>
        </Pressable>
      ) : null}
      {section.key === ORPHANS_KEY ? (
        <Text className="px-3 pb-3 text-xs text-ink-muted">
          Libros de carpetas que ya no están en la app. Puedes quitarlos o dejarlos para conservar su progreso.
        </Text>
      ) : null}
    </View>
  );
}

function BookRow({
  book,
  muted,
  onHide,
  onShow,
  onRemove,
}: {
  book: FolderBook;
  muted: string;
  onHide: () => void;
  onShow: () => void;
  onRemove: () => void;
}) {
  const where = parentPathOf(book.relativePath);
  return (
    <View className="mx-5 flex-row items-center gap-3 border-b border-black/5 py-2.5 pl-3 dark:border-white/5">
      {book.isMissing ? <FileX size={18} color={DANGER} /> : null}
      <View className={`flex-1 ${book.isHidden && !book.isMissing ? 'opacity-50' : ''}`}>
        <Text numberOfLines={1} className="text-[14px] font-medium text-ink dark:text-ink-dark">
          {book.title}
        </Text>
        <Text numberOfLines={1} className="text-xs text-ink-muted">
          {[formatLabel(book.format), where].filter(Boolean).join(' · ')}
        </Text>
        {book.isMissing || book.isHidden ? (
          <Text
            className={`text-[11px] font-semibold ${book.isMissing ? 'text-red-700 dark:text-red-300' : 'text-ink-muted'}`}>
            {book.isMissing ? 'Archivo eliminado o movido' : 'Oculto en la biblioteca'}
          </Text>
        ) : null}
      </View>
      {book.isMissing ? (
        <IconButton label={`Quitar ${book.title} de la app`} onPress={onRemove}>
          <Trash size={18} color={DANGER} />
        </IconButton>
      ) : book.isHidden ? (
        <IconButton label={`Mostrar ${book.title} en la biblioteca`} onPress={onShow}>
          <Eye size={19} color={ACCENT} />
        </IconButton>
      ) : (
        <IconButton label={`Ocultar ${book.title} de la biblioteca`} onPress={onHide}>
          <EyeOff size={19} color={muted} />
        </IconButton>
      )}
    </View>
  );
}

function IconButton({
  children,
  label,
  onPress,
  disabled,
}: {
  children: React.ReactNode;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      className={`rounded-full p-2.5 active:bg-black/5 dark:active:bg-white/10 ${disabled ? 'opacity-40' : ''}`}>
      {children}
    </Pressable>
  );
}
