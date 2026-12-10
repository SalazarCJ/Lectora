import { memo, type RefObject, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  ActivityIndicator,
  type GestureResponderEvent,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import Pdf, { type PdfRef, type TableContent } from 'react-native-pdf';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { useContainerSize } from '../hooks/use-container-size.ts';
import { pdfSideInset } from '../services/ergonomics.ts';
import { percentageFromPage } from '../services/progress-math.ts';
import { type ReaderEngineProps, type TocItem } from './types.ts';

/** Ajuste inicial: la página ocupa el ancho del visor (react-native-pdf `fitPolicy`). */
const FIT_WIDTH = 0;
/** Zoom relativo al ajuste: 1 = ancho del visor; no se deja encoger por debajo. */
const MIN_SCALE = 1;
const MAX_SCALE = 4;
/** Hueco entre páginas, visible solo mientras se desliza. */
const PAGE_GAP = 12;

/**
 * PDF con react-native-pdf (PdfRenderer/PDFKit nativos; solo renderiza las páginas
 * visibles, así que el consumo de memoria no crece con el tamaño del libro).
 *
 * Encuadre:
 * - El visor no se monta hasta medir el contenedor (`useContainerSize`): el ajuste nativo
 *   se calcula con el tamaño de la vista al cargar, y con ancho 0 la página salía diminuta.
 * - La página se ajusta al ancho; en tablet/horizontal con un margen lateral moderado
 *   (`pdfSideInset`). Si la página es más alta que la pantalla se desplaza en vertical.
 * - Al girar el dispositivo se vuelve a montar el visor en la página actual para recalcular
 *   el ajuste (iOS no lo recalcula por sí solo). El zoom del usuario (pellizco o doble toque)
 *   no se toca en ningún otro caso: `scale` es fijo y nunca se reasigna.
 * - Aparece con un fundido cuando el documento ya está cargado y colocado en su página.
 *
 * - Índice: los marcadores internos del PDF (tableContents), si los tiene.
 * - Selección de texto nativa: se guarda como cita con su página (no se dibuja sobre el
 *   PDF: el visor no expone coordenadas de la selección).
 * - Los temas cambian el fondo alrededor de las páginas; las páginas conservan sus colores.
 */
export function PdfReader({
  book,
  uri,
  initial,
  theme,
  view,
  onPosition,
  onToc,
  onSelection,
  onTap,
  onError,
  ref,
}: ReaderEngineProps) {
  // Panel "Vista": por páginas (horizontal) o continuo vertical; sentido derecha→izquierda
  const horizontal = view.layout !== 'vertical';
  const rtl = horizontal && view.direction === 'rtl';
  const layoutKey = `${horizontal ? 'h' : 'v'}-${rtl ? 'rtl' : 'ltr'}`;
  const pdf = useRef<PdfRef>(null);
  const total = useRef<number | null>(book.totalPages);
  const currentPage = useRef<number>(initial?.page ?? 1);

  const { size, onLayout } = useContainerSize();
  // Orientación de la ventana (no del contenedor): no cambia al abrir el teclado de una nota,
  // así que el visor solo se vuelve a montar al girar de verdad.
  const win = useWindowDimensions();
  const orientation = win.width > win.height ? 'landscape' : 'portrait';
  const inset = size ? pdfSideInset(size.width) : 0;

  // Página en la que arranca cada visor montado. Al girar, el visor nuevo abre donde se iba.
  const [visiblePage, setVisiblePage] = useState(initial?.page ?? 1);
  const [mount, setMount] = useState({ orientation, layoutKey, page: visiblePage });
  if (mount.orientation !== orientation || mount.layoutKey !== layoutKey) {
    setMount({ orientation, layoutKey, page: visiblePage });
  }

  // Sin estado de React para "cargado": un re-render del visor en Android recarga el PDF.
  const shown = useSharedValue(0);
  const pageStyle = useAnimatedStyle(() => ({ opacity: shown.value }));
  const loaderStyle = useAnimatedStyle(() => ({ opacity: 1 - shown.value }));
  useEffect(() => {
    // Al girar se monta un visor nuevo: se oculta hasta que vuelva a estar colocado
    shown.set(0);
  }, [orientation, layoutKey, shown]);

  useImperativeHandle(ref, () => {
    const go = (page: number) => {
      const max = total.current ?? page;
      pdf.current?.setPage(Math.max(1, Math.min(max, Math.round(page))));
    };
    return {
      goToPage: go,
      next: () => go(currentPage.current + 1),
      prev: () => go(currentPage.current - 1),
      goToTocItem: (item) => item.page && go(item.page),
      goToSearchHit: (hit) => hit.page && go(hit.page),
      goToAnnotation: (a) => a.page && go(a.page),
    };
  }, []);

  // Callbacks estables: el visor memoizado no debe recibir props nuevas en cada render.
  const handlers = useRef<PdfHandlers>({ onPosition, onToc, onSelection, onTap, onError });
  useEffect(() => {
    handlers.current = { onPosition, onToc, onSelection, onTap, onError };
  });
  const tapX = useRef<number | null>(null);
  const marginTap = useCallback((e: GestureResponderEvent) => onTap(e.nativeEvent.pageX), [onTap]);
  const onLoaded = useCallback(() => {
    shown.set(withTiming(1, { duration: 220 }));
  }, [shown]);

  return (
    // onTouchStart solo observa el toque (no lo consume): da la x para las zonas táctiles
    <View
      style={[styles.fill, styles.row, { backgroundColor: theme.background }]}
      onLayout={onLayout}
      onTouchStart={(e) => (tapX.current = e.nativeEvent.pageX)}>
      {inset > 0 ? <Pressable style={{ width: inset }} onPress={marginTap} accessible={false} /> : null}

      <Animated.View style={[styles.fill, pageStyle]}>
        {size ? (
          <FittedPdf
            key={`${orientation}-${layoutKey}`}
            pdfRef={pdf}
            uri={uri}
            background={theme.background}
            accent={theme.accent}
            startPage={mount.page}
            horizontal={horizontal}
            rtl={rtl}
            onPageSeen={setVisiblePage}
            currentPageRef={currentPage}
            totalRef={total}
            tapXRef={tapX}
            handlersRef={handlers}
            onLoaded={onLoaded}
          />
        ) : null}
      </Animated.View>

      {inset > 0 ? <Pressable style={{ width: inset }} onPress={marginTap} accessible={false} /> : null}

      <Animated.View style={[styles.loading, loaderStyle]} pointerEvents="none">
        <ActivityIndicator color={theme.accent} />
      </Animated.View>
    </View>
  );
}

type PdfHandlers = Pick<ReaderEngineProps, 'onPosition' | 'onToc' | 'onSelection' | 'onTap' | 'onError'>;

type FittedPdfProps = {
  pdfRef: RefObject<PdfRef | null>;
  uri: string;
  background: string;
  accent: string;
  currentPageRef: RefObject<number>;
  totalRef: RefObject<number | null>;
  tapXRef: RefObject<number | null>;
  handlersRef: RefObject<PdfHandlers>;
  onLoaded: () => void;
  startPage: number;
  onPageSeen: (page: number) => void;
  horizontal: boolean;
  rtl: boolean;
};

/**
 * El visor nativo, memoizado. En Android react-native-pdf recarga el documento entero
 * (y pierde el zoom) con cualquier actualización de props, así que solo se re-renderiza si
 * cambia el archivo o el tema; los cambios de tamaño llegan por layout, no por props.
 */
const FittedPdf = memo(function FittedPdf({
  pdfRef,
  uri,
  background,
  accent,
  currentPageRef,
  totalRef,
  tapXRef,
  handlersRef,
  onLoaded,
  startPage,
  onPageSeen,
  horizontal,
  rtl,
}: FittedPdfProps) {

  return (
    <Pdf
      ref={pdfRef}
      source={{ uri }}
      page={startPage}
      horizontal={horizontal}
      enablePaging={horizontal}
      enableRTL={rtl}
      fitPolicy={FIT_WIDTH}
      scale={MIN_SCALE}
      minScale={MIN_SCALE}
      maxScale={MAX_SCALE}
      spacing={PAGE_GAP}
      enableAntialiasing
      enableDoubleTapZoom
      enableTextSelection
      style={[styles.fill, { backgroundColor: background }]}
      renderActivityIndicator={() => <ActivityIndicator color={accent} />}
      onLoadComplete={(numberOfPages, _path, _size, tableContents) => {
        totalRef.current = numberOfPages;
        const page = Math.min(currentPageRef.current, numberOfPages);
        currentPageRef.current = page;
        handlersRef.current.onToc(flattenToc(tableContents ?? []));
        handlersRef.current.onPosition({
          page,
          totalPages: numberOfPages,
          percentage: percentageFromPage(page, numberOfPages),
        });
        onLoaded();
      }}
      onPageChanged={(page, numberOfPages) => {
        currentPageRef.current = page;
        totalRef.current = numberOfPages;
        onPageSeen(page);
        handlersRef.current.onPosition({
          page,
          totalPages: numberOfPages,
          percentage: percentageFromPage(page, numberOfPages),
          atEnd: page >= numberOfPages,
        });
      }}
      onTextSelectionChange={({ nativeEvent }) => {
        if (nativeEvent.type === 'selectionChanged' && nativeEvent.text.trim()) {
          handlersRef.current.onSelection({ text: nativeEvent.text.trim(), cfiRange: null, page: currentPageRef.current });
        } else {
          handlersRef.current.onSelection(null);
        }
      }}
      onPageSingleTap={() => handlersRef.current.onTap(tapXRef.current)}
      onError={(e) => {
        const msg = String((e as Error)?.message ?? e);
        handlersRef.current.onError(
          /password/i.test(msg) ? 'Este PDF está protegido con contraseña.' : `No se pudo abrir el PDF: ${msg}`,
        );
        onLoaded();
      }}
    />
  );
});

/** Índice del PDF en lista plana con profundidad. `pageIdx` es 0-based. */
function flattenToc(items: TableContent[], depth = 0, out: TocItem[] = []): TocItem[] {
  items.forEach((item, i) => {
    out.push({ id: `${depth}-${out.length}-${i}`, label: item.title.trim() || '—', depth, page: item.pageIdx + 1 });
    if (item.children?.length) flattenToc(item.children, depth + 1, out);
  });
  return out;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row' },
  loading: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
});
