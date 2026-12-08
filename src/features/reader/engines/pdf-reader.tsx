import { useImperativeHandle, useRef } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Pdf, { type PdfRef, type TableContent } from 'react-native-pdf';

import { percentageFromPage } from '../services/progress-math.ts';
import { type ReaderEngineProps, type TocItem } from './types.ts';

/**
 * PDF con react-native-pdf (PdfRenderer/PDFKit nativos; solo renderiza las páginas
 * visibles, así que el consumo de memoria no crece con el tamaño del libro).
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
  onPosition,
  onToc,
  onSelection,
  onTap,
  onError,
  ref,
}: ReaderEngineProps) {
  const pdf = useRef<PdfRef>(null);
  const total = useRef<number | null>(book.totalPages);
  const currentPage = useRef<number>(initial?.page ?? 1);
  const tapX = useRef<number | null>(null);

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

  return (
    // onTouchStart solo observa el toque (no lo consume): da la x para las zonas táctiles
    <View
      style={[styles.fill, { backgroundColor: theme.background }]}
      onTouchStart={(e) => (tapX.current = e.nativeEvent.pageX)}>
      <Pdf
        ref={pdf}
        source={{ uri }}
        page={initial?.page ?? 1}
        horizontal
        enablePaging
        fitPolicy={2} // página completa a la medida de la pantalla (ancho y alto)
        spacing={0}
        enableAntialiasing
        enableDoubleTapZoom
        enableTextSelection
        style={[styles.fill, { backgroundColor: theme.background }]}
        renderActivityIndicator={() => <ActivityIndicator color={theme.accent} />}
        onLoadComplete={(numberOfPages, _path, _size, tableContents) => {
          total.current = numberOfPages;
          const page = Math.min(currentPage.current, numberOfPages);
          onToc(flattenToc(tableContents ?? []));
          onPosition({ page, totalPages: numberOfPages, percentage: percentageFromPage(page, numberOfPages) });
        }}
        onPageChanged={(page, numberOfPages) => {
          currentPage.current = page;
          total.current = numberOfPages;
          onPosition({
            page,
            totalPages: numberOfPages,
            percentage: percentageFromPage(page, numberOfPages),
            atEnd: page >= numberOfPages,
          });
        }}
        onTextSelectionChange={({ nativeEvent }) => {
          if (nativeEvent.type === 'selectionChanged' && nativeEvent.text.trim()) {
            onSelection({ text: nativeEvent.text.trim(), cfiRange: null, page: currentPage.current });
          } else {
            onSelection(null);
          }
        }}
        onPageSingleTap={() => onTap(tapX.current)}
        onError={(e) => {
          const msg = String((e as Error)?.message ?? e);
          onError(/password/i.test(msg) ? 'Este PDF está protegido con contraseña.' : `No se pudo abrir el PDF: ${msg}`);
        }}
      />
    </View>
  );
}

/** Índice del PDF en lista plana con profundidad. `pageIdx` es 0-based. */
function flattenToc(items: TableContent[], depth = 0, out: TocItem[] = []): TocItem[] {
  items.forEach((item, i) => {
    out.push({ id: `${depth}-${out.length}-${i}`, label: item.title.trim() || '—', depth, page: item.pageIdx + 1 });
    if (item.children?.length) flattenToc(item.children, depth + 1, out);
  });
  return out;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
