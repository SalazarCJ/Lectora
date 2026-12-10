import { and, eq, isNull } from 'drizzle-orm';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ChevronLeft } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Dimensions, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { db } from '@/db/client';
import { type Book, bookmarks as bookmarksTable, books, type HighlightColor, highlights as highlightsTable } from '@/db/schema';
import { useLiveSelect } from '@/db/use-live-select';
import { displayTextOr } from '@/features/library/parsers/display-text';
import { fileExistsAt } from '@/features/library/services/book-files.service';

import { AppearancePanel } from '../components/appearance-panel.tsx';
import { NavigationSheet } from '../components/navigation-sheet.tsx';
import { type NoteDraft, NoteEditor } from '../components/note-editor.tsx';
import { ReaderChrome } from '../components/reader-chrome.tsx';
import { SearchSheet } from '../components/search-sheet.tsx';
import { SelectionToolbar } from '../components/selection-toolbar.tsx';
import { SleepOverlay, SleepPanel } from '../components/sleep-timer.tsx';
import { TtsBar } from '../components/tts-bar.tsx';
import { ViewPanel } from '../components/view-panel.tsx';
import { ComicReader } from '../engines/comic-reader.tsx';
import { EpubReader } from '../engines/epub-reader.tsx';
import { PdfReader } from '../engines/pdf-reader.tsx';
import { TxtReader } from '../engines/txt-reader.tsx';
import {
  CAPABILITIES,
  type InitialPosition,
  type ReaderEngineHandle,
  type ReaderEngineProps,
  type TextSelection,
  type TocItem,
} from '../engines/types.ts';
import { useOrientationLock } from '../hooks/use-orientation-lock.ts';
import { useProgressAutosave } from '../hooks/use-progress-autosave.ts';
import { useReaderBrightness } from '../hooks/use-reader-brightness.ts';
import { useSleepTimer } from '../hooks/use-sleep-timer.ts';
import { useTts } from '../hooks/use-tts.ts';
import { AnnotationsService } from '../services/annotations.service.ts';
import { applyReadingDirection, chapterKeyAt, tapAction } from '../services/ergonomics.ts';
import { ensureReadableUri } from '../services/local-copy.ts';
import { type ReaderPosition } from '../services/progress-math.ts';
import { ProgressStore } from '../services/progress-store.ts';
import {
  useComicView,
  useOrientationLockPref,
  useReaderTheme,
  useTapZoneMode,
  useTypography,
} from '../store/reader-prefs.ts';
import { type ReaderTheme } from '../theme/reader-themes.ts';

/** Formatos que necesitan una ruta file:// (visor nativo o WebView). */
const NEEDS_FILE_URI = new Set<Book['format']>(['pdf', 'epub']);
const KEEP_AWAKE_TAG = 'reader';

export function ReaderScreen({ bookId }: { bookId: string }) {
  const book = useMemo(() => db.select().from(books).where(eq(books.id, bookId)).get() ?? null, [bookId]);
  // Se comprueba una vez al abrir: si el archivo ya no está no se monta ningún visor
  const [fileGone] = useState(() => !!book && (book.isMissing || !fileExistsAt(book.fileUri)));
  const [theme, setTheme] = useReaderTheme();
  const [typography, setTypography] = useTypography();
  const { brightness, setBrightness } = useReaderBrightness();
  const [tapMode, setTapMode] = useTapZoneMode();
  const [view, setView] = useComicView(bookId);
  const [orientationPref, setOrientationPref] = useOrientationLockPref();
  useOrientationLock(orientationPref);
  const engine = useRef<ReaderEngineHandle>(null);
  const caps = CAPABILITIES[book?.format ?? 'mobi'];

  // Estado inicial: se lee una sola vez al abrir
  const [initial] = useState<InitialPosition>(() => {
    const saved = ProgressStore.loadInitial(bookId);
    return saved ? { page: saved.page, cfi: saved.cfi } : null;
  });
  const [initialHighlights] = useState(() => AnnotationsService.listHighlights(bookId));

  const [position, setPosition] = useState<ReaderPosition | null>(null);
  const [uri, setUri] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chrome, setChrome] = useState(true);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [selection, setSelection] = useState<TextSelection | null>(null);
  const [noteDraft, setNoteDraft] = useState<NoteDraft | null>(null);
  const [sheet, setSheet] = useState<'none' | 'navigation' | 'search'>('none');

  const { data: annotations } = useLiveSelect(
    async () => ({
      highlights: db
        .select()
        .from(highlightsTable)
        .where(and(eq(highlightsTable.bookId, bookId), isNull(highlightsTable.deletedAt)))
        .all(),
      bookmarks: db
        .select()
        .from(bookmarksTable)
        .where(and(eq(bookmarksTable.bookId, bookId), isNull(bookmarksTable.deletedAt)))
        .all(),
    }),
    ['highlights', 'bookmarks'],
    { highlights: initialHighlights, bookmarks: [] },
    { deps: [bookId] },
  );

  const { report } = useProgressAutosave(bookId);
  const tts = useTts(engine, book?.language);

  // Temporizador de sueño: al vencer se para la voz, se avisa y la pantalla puede apagarse
  const chapterKey = useMemo(() => chapterKeyAt(position, toc), [position, toc]);
  const [asleep, setAsleep] = useState(false);
  const sleep = useSleepTimer(() => {
    tts.stop();
    setChrome(false);
    setAsleep(true);
  });

  // La pantalla no se apaga mientras se lee, salvo cuando venció el temporizador
  useEffect(() => {
    if (asleep) return;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
    };
  }, [asleep]);

  // Archivo movido o eliminado: se marca para que la biblioteca lo muestre como tal
  useEffect(() => {
    if (book && fileGone && !book.isMissing) {
      db.update(books)
        .set({ isMissing: true, missingSince: Date.now() })
        .where(eq(books.id, book.id))
        .run();
    }
  }, [book, fileGone]);

  // TXT y CBZ se leen con expo-file-system directamente (admite content://)
  const directUri = book && !fileGone && !NEEDS_FILE_URI.has(book.format) ? book.fileUri : null;
  const engineUri = directUri ?? uri;

  useEffect(() => {
    if (!book || fileGone || !NEEDS_FILE_URI.has(book.format)) return;
    let cancelled = false;
    ensureReadableUri(book, () => setCopying(true))
      .then((u) => !cancelled && setUri(u))
      .catch((e) => !cancelled && setError(`No se pudo acceder al archivo. ${String(e)}`))
      .finally(() => !cancelled && setCopying(false));
    return () => {
      cancelled = true;
    };
  }, [book, fileGone]);

  // El menú se muestra al abrir y se oculta solo para dejar la página limpia
  useEffect(() => {
    const t = setTimeout(() => setChrome(false), 2500);
    return () => clearTimeout(t);
  }, []);

  // --- callbacks estables para el motor (memo) ---------------------------------
  const tocRef = useRef(toc);
  useEffect(() => {
    tocRef.current = toc;
  }, [toc]);
  const { notifyChapter } = sleep;
  const onPosition = useCallback(
    (pos: ReaderPosition) => {
      setPosition(pos);
      report(pos);
      notifyChapter(chapterKeyAt(pos, tocRef.current));
    },
    [report, notifyChapter],
  );
  // Toque en la página: con el menú abierto lo cierra; si no, pasa página o abre el menú
  // según la zona tocada. Refs para que el callback sea estable (el motor está memoizado).
  const chromeRef = useRef(chrome);
  const tapModeRef = useRef(tapMode);
  // De derecha a izquierda (manga o PDF por páginas) se avanza tocando la izquierda
  const rtl = view.direction === 'rtl' && view.layout !== 'vertical' && caps.viewModes != null;
  const rtlRef = useRef(rtl);
  useEffect(() => {
    chromeRef.current = chrome;
    tapModeRef.current = tapMode;
    rtlRef.current = rtl;
  });
  const onTap = useCallback((pageX: number | null) => {
    if (chromeRef.current) return setChrome(false);
    const action = applyReadingDirection(
      tapAction(pageX, Dimensions.get('window').width, tapModeRef.current),
      rtlRef.current,
    );
    if (action === 'next') engine.current?.next();
    else if (action === 'prev') engine.current?.prev();
    else setChrome(true);
  }, []);
  const onError = useCallback((msg: string) => setError(msg), []);
  const onPressHighlight = useCallback(
    (id: string) => {
      const h = AnnotationsService.listHighlights(bookId).find((x) => x.id === id);
      if (h) setNoteDraft({ highlightId: h.id, quote: h.text, note: h.note ?? '', color: h.color, page: h.page });
    },
    [bookId],
  );

  // --- acciones -------------------------------------------------------------------
  const bookmarked = !!position && annotations.bookmarks.some((b) => b.page === position.page);

  async function toggleBookmark() {
    if (!position) return;
    const chapter = toc.reduce<string | null>(
      (acc, t) => (t.page != null && t.page <= position.page ? t.label : acc),
      null,
    );
    await AnnotationsService.toggleBookmark(bookId, position.page, position.cfi ?? null, chapter);
  }

  async function highlightSelection(color: HighlightColor, note: string | null = null) {
    if (!selection) return;
    const row = await AnnotationsService.addHighlight({
      bookId,
      text: selection.text,
      color,
      page: selection.page ?? position?.page ?? null,
      epubCfiRange: selection.cfiRange,
      note,
    });
    if (caps.drawHighlights) engine.current?.showHighlight?.(row);
    engine.current?.clearSelection?.();
    setSelection(null);
  }

  async function saveNote(draft: NoteDraft) {
    setNoteDraft(null);
    if (!draft.highlightId) {
      if (selection && draft.quote) {
        await highlightSelection(draft.color, draft.note || null);
      } else {
        await AnnotationsService.addHighlight({
          bookId,
          text: null,
          color: draft.color,
          page: draft.page,
          epubCfiRange: null,
          note: draft.note || null,
        });
      }
      return;
    }
    const before = annotations.highlights.find((h) => h.id === draft.highlightId);
    await AnnotationsService.updateHighlight(draft.highlightId, { note: draft.note || null, color: draft.color });
    if (before && caps.drawHighlights && before.color !== draft.color) {
      engine.current?.hideHighlight?.(before);
      engine.current?.showHighlight?.({ ...before, color: draft.color });
    }
  }

  function deleteHighlight(id: string) {
    Alert.alert('¿Eliminar subrayado?', 'Se borrará también su nota.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar',
        style: 'destructive',
        onPress: async () => {
          const h = annotations.highlights.find((x) => x.id === id);
          setNoteDraft(null);
          await AnnotationsService.deleteHighlight(id);
          if (h && caps.drawHighlights) engine.current?.hideHighlight?.(h);
        },
      },
    ]);
  }

  async function exportNotes() {
    try {
      await AnnotationsService.exportMarkdown(bookId);
    } catch (e) {
      Alert.alert('No se pudo exportar', String(e));
    }
  }

  // --- render ---------------------------------------------------------------------
  if (!book) return <Message theme={theme} text="Este libro ya no está en la biblioteca." />;
  if (fileGone) {
    return (
      <Message
        theme={theme}
        text={`Archivo eliminado\n\n«${displayTextOr(book.title, book.fileName)}» ya no está en su carpeta: se movió o se eliminó del teléfono. Tu progreso y tus notas se conservan; si vuelves a ponerlo en una carpeta escaneada y escaneas de nuevo, podrás seguir leyendo.`}
      />
    );
  }
  if (book.format === 'mobi') {
    return (
      <Message
        theme={theme}
        text="La lectura de MOBI/AZW3 llegará en una próxima versión (motor foliate-js). Mientras tanto, puedes convertirlo a EPUB con Calibre y volver a escanear la carpeta."
      />
    );
  }
  if (error) return <Message theme={theme} text={error} />;

  const typographyMode = book.format === 'epub' ? 'epub' : book.format === 'txt' ? 'txt' : null;

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <StatusBar style={theme.statusBar} hidden={!chrome} animated />
      {engineUri ? (
        <Engine
          ref={engine}
          book={book}
          uri={engineUri}
          initial={initial}
          theme={theme}
          typography={typography}
          initialHighlights={initialHighlights}
          view={view}
          onPosition={onPosition}
          onToc={setToc}
          onSelection={setSelection}
          onPressHighlight={onPressHighlight}
          onTap={onTap}
          onError={onError}
        />
      ) : (
        <View className="flex-1 items-center justify-center gap-3">
          <ActivityIndicator color={theme.accent} />
          {copying ? (
            <Text style={{ color: theme.muted }} className="text-sm">
              Preparando el libro…
            </Text>
          ) : null}
        </View>
      )}

      <ReaderChrome
        visible={chrome && !selection}
        title={displayTextOr(book.title, book.fileName)}
        position={position}
        theme={theme}
        capabilities={caps}
        bookmarked={bookmarked}
        onToggleBookmark={toggleBookmark}
        onOpenNavigation={() => setSheet('navigation')}
        onOpenSearch={() => setSheet('search')}
        onStartSpeech={() => {
          setChrome(false);
          tts.start();
        }}
        onJumpToPage={(p) => engine.current?.goToPage(p)}
        appearance={
          <AppearancePanel
            theme={theme}
            onChangeTheme={setTheme}
            typography={typography}
            onChangeTypography={setTypography}
            typographyMode={typographyMode}
            brightness={brightness}
            onChangeBrightness={setBrightness}
            tapMode={tapMode}
            onChangeTapMode={setTapMode}
          />
        }
        viewPanel={
          <ViewPanel
            theme={theme}
            mode={caps.viewModes}
            view={view}
            onChangeView={setView}
            orientation={orientationPref}
            onChangeOrientation={setOrientationPref}
            onOpenOverview={
              caps.overview
                ? () => {
                    setChrome(false);
                    engine.current?.openOverview?.();
                  }
                : undefined
            }
          />
        }
        sleepTimer={sleep.timer}
        sleepPanel={
          <SleepPanel
            theme={theme}
            timer={sleep.timer}
            canUseChapter={chapterKey != null}
            onStart={(option) => sleep.start(option, chapterKey)}
            onCancel={sleep.cancel}
          />
        }
      />

      <TtsBar
        theme={theme}
        state={tts.state}
        rate={tts.rate}
        onPause={tts.pause}
        onResume={tts.resume}
        onStop={tts.stop}
        onRate={tts.changeRate}
      />

      {selection && caps.selection ? (
        <SelectionToolbar
          theme={theme}
          canDraw={caps.drawHighlights}
          onHighlight={(c) => highlightSelection(c)}
          onNote={() =>
            setNoteDraft({
              highlightId: null,
              quote: selection.text,
              note: '',
              color: 'yellow',
              page: selection.page ?? position?.page ?? null,
            })
          }
          onDismiss={() => {
            engine.current?.clearSelection?.();
            setSelection(null);
          }}
        />
      ) : null}

      <NavigationSheet
        visible={sheet === 'navigation'}
        theme={theme}
        toc={toc}
        bookmarks={annotations.bookmarks}
        highlights={annotations.highlights}
        currentPage={position?.page ?? null}
        onClose={() => setSheet('none')}
        onSelectToc={(item) => engine.current?.goToTocItem(item)}
        onSelectAnnotation={(a) => engine.current?.goToAnnotation(a)}
        onDeleteBookmark={(id) => AnnotationsService.deleteBookmark(id)}
        onEditHighlight={onPressHighlight}
        onExport={exportNotes}
        onAddPageNote={() =>
          setNoteDraft({ highlightId: null, quote: null, note: '', color: 'yellow', page: position?.page ?? null })
        }
      />

      {caps.search ? (
        <SearchSheet
          visible={sheet === 'search'}
          theme={theme}
          onClose={() => setSheet('none')}
          search={(q) => engine.current?.search?.(q) ?? Promise.resolve([])}
          onSelect={(hit) => engine.current?.goToSearchHit(hit)}
        />
      ) : null}

      <NoteEditor
        draft={noteDraft}
        theme={theme}
        canDraw={caps.drawHighlights}
        onSave={saveNote}
        onDelete={deleteHighlight}
        onClose={() => setNoteDraft(null)}
      />

      <SleepOverlay
        visible={asleep}
        onContinue={() => setAsleep(false)}
        onExtend={() => {
          setAsleep(false);
          sleep.start(15, null);
        }}
      />
    </View>
  );
}

/** Memo: los cambios de página re-renderizan la pantalla, no el motor. */
const Engine = memo(function Engine(props: ReaderEngineProps) {
  switch (props.book.format) {
    case 'pdf':
      return <PdfReader {...props} />;
    case 'epub':
      return <EpubReader {...props} />;
    case 'txt':
      return <TxtReader {...props} />;
    case 'cbz':
    case 'cbr':
    case 'zip':
    case 'images':
      return <ComicReader {...props} />;
    default:
      return null;
  }
});

function Message({ theme, text }: { theme: ReaderTheme; text: string }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <StatusBar style={theme.statusBar} />
      <Pressable
        onPress={() => router.back()}
        className="flex-row items-center gap-1 p-4"
        accessibilityRole="button"
        accessibilityLabel="Volver a la biblioteca">
        <ChevronLeft size={22} color={theme.accent} />
        <Text style={{ color: theme.accent }} className="text-base">
          Biblioteca
        </Text>
      </Pressable>
      <View className="flex-1 items-center justify-center px-10">
        <Text style={{ color: theme.text }} className="text-center text-base leading-6">
          {text}
        </Text>
      </View>
    </SafeAreaView>
  );
}
