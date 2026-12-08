import {
  type Location,
  Reader,
  ReaderProvider,
  type SearchResult,
  type Section,
  useReader,
} from '@epubjs-react-native/core';
import { useFileSystem } from '@epubjs-react-native/expo-file-system';
import { Directory, File, Paths } from 'expo-file-system';
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type Highlight } from '@/db/schema';

import { OPENDYSLEXIC_WOFF2_BASE64 } from '../assets/opendyslexic.generated.ts';
import { useContainerSize } from '../hooks/use-container-size.ts';
import { clampPercentage } from '../services/progress-math.ts';
import { epubThemeFor, epubTypographyCss, HIGHLIGHT_FILL } from '../theme/reader-themes.ts';
import { type ReaderEngineProps, type SearchHit, type TocItem } from './types.ts';

/** Debe ser constante: las locations en caché solo valen para este tamaño. */
const CHARS_PER_LOCATION = 1600;

const FONT_FACE_CSS = `@font-face { font-family: 'OpenDyslexic'; font-weight: 400; font-style: normal;
  src: url(data:font/woff2;base64,${OPENDYSLEXIC_WOFF2_BASE64}) format('woff2'); }`;

/**
 * EPUB con epub.js en un WebView, paginado (deslizar para pasar página).
 *
 * Paginación estable: epub.js divide el libro en "locations" de ~1600 caracteres; se usan
 * como páginas ("Pág. 128 de 304") y para el porcentaje. Generarlas tarda unos segundos
 * en libros largos, así que se guardan en caché por huella.
 */
export function EpubReader(props: ReaderEngineProps) {
  return (
    <ReaderProvider>
      <EpubReaderInner {...props} />
    </ReaderProvider>
  );
}

function EpubReaderInner({
  book,
  uri,
  initial,
  theme,
  typography,
  initialHighlights,
  onPosition,
  onToc,
  onSelection,
  onPressHighlight,
  onTap,
  onError,
  ref,
}: ReaderEngineProps) {
  const { size, onLayout } = useContainerSize();
  const insets = useSafeAreaInsets();
  const reader = useReader();
  const {
    changeTheme,
    changeFontSize,
    injectJavascript,
    goToLocation,
    getLocations,
    search,
    addAnnotation,
    goNext,
    goPrevious,
  } = reader;
  const [cachedLocations] = useState(() => readLocations(book.fingerprint));
  const [ready, setReady] = useState(false);
  const epubTheme = useMemo(() => epubThemeFor(theme), [theme]);
  const currentPage = useRef(initial?.page ?? 1);
  const tapX = useRef<number | null>(null);
  const pendingSearch = useRef<((hits: SearchHit[]) => void) | null>(null);
  const pendingText = useRef<((text: string | null) => void) | null>(null);

  // Tema en caliente, sin recargar el libro
  useEffect(() => {
    changeTheme(epubTheme);
  }, [changeTheme, epubTheme]);

  // Tipografía: CSS propio inyectado en cada capítulo (actual y futuros)
  useEffect(() => {
    if (!ready) return;
    const css = epubTypographyCss(typography, FONT_FACE_CSS);
    changeFontSize(`${typography.fontSize}%`);
    injectJavascript(applyCssScript(css));
  }, [ready, typography, changeFontSize, injectJavascript]);

  const drawHighlight = useCallback(
    (h: Highlight) => {
      if (!h.epubCfiRange) return;
      addAnnotation('highlight', h.epubCfiRange, { id: h.id }, { color: HIGHLIGHT_FILL[h.color], opacity: 0.4 });
    },
    [addAnnotation],
  );

  function requestText(script: string): Promise<string | null> {
    return new Promise((resolve) => {
      pendingText.current?.(null);
      pendingText.current = resolve;
      injectJavascript(script);
      setTimeout(() => {
        if (pendingText.current === resolve) {
          pendingText.current = null;
          resolve(null);
        }
      }, 8000);
    });
  }

  useImperativeHandle(
    ref,
    () => ({
      goToPage: (page) => {
        const locations = getLocations();
        const cfi = locations[Math.max(0, Math.min(locations.length - 1, Math.round(page) - 1))];
        if (cfi) goToLocation(cfi);
      },
      next: () => goNext(),
      prev: () => goPrevious(),
      goToTocItem: (item) => item.href && goToLocation(item.href),
      goToSearchHit: (hit) => hit.cfi && goToLocation(hit.cfi),
      goToAnnotation: (a) => a.cfi && goToLocation(a.cfi),
      search: (query) =>
        new Promise<SearchHit[]>((resolve) => {
          pendingSearch.current?.([]);
          pendingSearch.current = resolve;
          search(query, 1, 200);
        }),
      startSpeech: () => requestText(SPEECH_FROM_HERE_SCRIPT),
      nextSpeech: () => requestText(SPEECH_NEXT_SECTION_SCRIPT),
      showHighlight: drawHighlight,
      hideHighlight: (h) => h.epubCfiRange && reader.removeAnnotationByCfi(h.epubCfiRange),
      clearSelection: () => reader.removeSelection(),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drawHighlight, getLocations, goToLocation, goNext, goPrevious, search],
  );

  const report = (totalLocations: number, loc: Location | null, fallbackProgress01: number) => {
    if (!loc?.start) return;
    const index = loc.start.location;
    const hasLocations = totalLocations > 0 && typeof index === 'number' && index >= 0;
    const percentage = hasLocations
      ? clampPercentage((index / Math.max(1, totalLocations - 1)) * 100)
      : clampPercentage((loc.start.percentage ?? fallbackProgress01) * 100);
    const page = hasLocations ? index + 1 : 1;
    currentPage.current = page;
    onPosition({
      page,
      totalPages: hasLocations ? totalLocations : null,
      percentage: loc.atEnd ? 100 : percentage,
      cfi: loc.start.cfi,
      chapterHref: loc.start.href,
      atEnd: !!loc.atEnd,
    });
  };

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.background,
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
        paddingHorizontal: typography.margin,
      }}>
      {/* El libro ocupa exactamente el área medida: se adapta a cualquier pantalla */}
      {/* onTouchStart solo observa el toque: epub.js no da la x en onSingleTap */}
      <View style={{ flex: 1 }} onLayout={onLayout} onTouchStart={(e) => (tapX.current = e.nativeEvent.pageX)}>
        {size ? (
          <Reader
            src={uri}
            fileSystem={useFileSystem}
            width={size.width}
            height={size.height}
            initialLocation={initial?.cfi ?? undefined}
            initialLocations={cachedLocations ?? undefined}
            defaultTheme={epubTheme}
            flow="paginated"
            charactersPerLocation={CHARS_PER_LOCATION}
            enableSwipe
            enableSelection
            onSingleTap={() => onTap(tapX.current)}
            renderLoadingFileComponent={() => <Loading color={theme.accent} bg={theme.background} />}
            renderOpeningBookComponent={() => <Loading color={theme.accent} bg={theme.background} />}
            onReady={(total, loc, progress) => {
              setReady(true);
              initialHighlights.forEach(drawHighlight);
              report(total, loc, progress);
            }}
            onLocationChange={(total, loc) => report(total, loc, 0)}
            onLocationsReady={(_key, locations) => writeLocations(book.fingerprint, locations)}
            onNavigationLoaded={({ toc }) => onToc(flattenToc(toc))}
            onSelected={(text, cfiRange) =>
              onSelection(text?.trim() ? { text: text.trim(), cfiRange, page: currentPage.current } : null)
            }
            onPressAnnotation={(annotation) => {
              const id = (annotation.data as { id?: string } | undefined)?.id;
              if (id) onPressHighlight(id);
            }}
            onSearch={(results: SearchResult[]) => {
              pendingSearch.current?.(
                results.map((r, i) => ({ id: `${i}-${r.cfi}`, excerpt: r.excerpt.trim(), cfi: r.cfi })),
              );
              pendingSearch.current = null;
            }}
            onWebViewMessage={(event: { type?: string; text?: string | null }) => {
              if (event?.type === 'lectoraText') {
                pendingText.current?.(event.text ?? null);
                pendingText.current = null;
              }
            }}
            onDisplayError={(reason) => onError(`No se pudo abrir el EPUB: ${reason}`)}
          />
        ) : null}
      </View>
    </View>
  );
}

function flattenToc(sections: Section[], depth = 0, out: TocItem[] = []): TocItem[] {
  for (const s of sections) {
    out.push({ id: `${s.id || s.href}-${out.length}`, label: (s.label ?? '').trim() || '—', depth, href: s.href });
    if (s.subitems?.length) flattenToc(s.subitems as Section[], depth + 1, out);
  }
  return out;
}

function Loading({ color, bg }: { color: string; bg: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: bg }}>
      <ActivityIndicator color={color} />
    </View>
  );
}

// --- Scripts inyectados en el WebView (tienen acceso a `book` y `rendition`) -----------

/** Aplica (o actualiza) un <style id="lectora-typo"> en el capítulo actual y en los futuros. */
function applyCssScript(css: string): string {
  return `(function () {
    window.__lectoraCss = ${JSON.stringify(css)};
    function apply(contents) {
      var doc = contents.document;
      var el = doc.getElementById('lectora-typo');
      if (!el) { el = doc.createElement('style'); el.id = 'lectora-typo'; doc.head.appendChild(el); }
      el.textContent = window.__lectoraCss;
    }
    if (!window.__lectoraHook) {
      window.__lectoraHook = true;
      rendition.hooks.content.register(apply);
    }
    rendition.getContents().forEach(apply);
  })(); true;`;
}

function post(textExpr: string) {
  return `window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'lectoraText', text: ${textExpr} }));`;
}

/** Texto desde el inicio de la página visible hasta el final del capítulo. */
const SPEECH_FROM_HERE_SCRIPT = `(function () {
  try {
    var loc = rendition.currentLocation();
    var start = rendition.getRange(loc.start.cfi);
    var doc = rendition.getContents()[0].document;
    var r = doc.createRange();
    r.setStart(start.startContainer, start.startOffset);
    r.setEndAfter(doc.body.lastChild);
    ${post('r.toString()')}
  } catch (e) {
    try { ${post('rendition.getContents()[0].document.body.innerText')} } catch (e2) { ${post('null')} }
  }
})(); true;`;

/** Pasa al siguiente capítulo del spine y devuelve todo su texto (null al final). */
const SPEECH_NEXT_SECTION_SCRIPT = `(function () {
  try {
    var idx = rendition.currentLocation().start.index;
    var next = book.spine.get(idx + 1);
    if (!next) { ${post('null')} return; }
    rendition.display(next.href).then(function () {
      var doc = rendition.getContents()[0].document;
      ${post("doc.body.innerText || ''")}
    });
  } catch (e) { ${post('null')} }
})(); true;`;

// --- caché de locations ------------------------------------------------------

function locationsFile(fingerprint: string): File {
  const dir = new Directory(Paths.cache, 'epub-locations');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return new File(dir, `${fingerprint.replace(/[^a-z0-9]/gi, '_')}.json`);
}

function readLocations(fingerprint: string): string[] | null {
  try {
    const f = locationsFile(fingerprint);
    if (!f.exists) return null;
    const parsed = JSON.parse(f.textSync());
    return Array.isArray(parsed) && parsed.length ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocations(fingerprint: string, locations: string[]) {
  try {
    locationsFile(fingerprint)
      .write(JSON.stringify(locations))
      .catch((e) => console.warn('[epub] no se pudieron guardar las locations', e));
  } catch (e) {
    console.warn('[epub] no se pudieron guardar las locations', e);
  }
}
