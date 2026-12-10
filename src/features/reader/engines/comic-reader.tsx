import { FlashList, type FlashListRef, type ViewToken } from '@shopify/flash-list';
import { Image } from 'expo-image';
import { X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { comicChapters } from '@/features/library/parsers/comic-archive';

import { useContainerSize } from '../hooks/use-container-size.ts';
import {
  buildSpreads,
  type ComicView,
  pageBox,
  type PageFit,
  type PageRotation,
  spreadIndexOf,
  toDisplayIndex,
  trimScale,
  verticalItemHeight,
  visualOrder,
} from '../services/comic-layout.ts';
import { percentageFromPage } from '../services/progress-math.ts';
import { type ReaderTheme } from '../theme/reader-themes.ts';
import { describeOpenError, openPageSource, type PageSource } from './page-source.ts';
import { type ReaderEngineProps, type TocItem } from './types.ts';

/** Pantallas que se preparan por delante y por detrás de la actual. */
const PREFETCH = 2;
/** Páginas extraídas que se mantienen alrededor de la actual; el resto se libera. */
const KEEP_WINDOW = 12;
const OVERVIEW_COLUMNS = 3;

type PageState = { uris: Record<number, string>; failed: Record<number, true>; aspects: Record<number, number> };

/**
 * Lector de páginas-imagen: CBZ, ZIP, CBR/RAR (sin compresión) y carpetas de imágenes.
 *
 * - 1 página, 2 páginas (portada sola) o lectura vertical continua.
 * - Sentido izquierda→derecha o derecha→izquierda (manga), con las zonas táctiles invertidas.
 * - Ajuste a página entera o a lo ancho (desplazando dentro de la página).
 * - Recorte de márgenes y rotación de la página.
 * - Capítulos = subcarpetas internas (índice), vista rápida en miniaturas.
 * Solo se extraen las páginas cercanas a la actual y se liberan las lejanas, así un cómic
 * de cientos de MB no llena el almacenamiento.
 */
export function ComicReader({ book, uri, initial, theme, view, onPosition, onToc, onTap, onError, ref }: ReaderEngineProps) {
  const { size, onLayout } = useContainerSize();
  const [source, setSource] = useState<PageSource | null>(null);
  const [state, setState] = useState<PageState>({ uris: {}, failed: {}, aspects: {} });
  const [overview, setOverview] = useState(false);
  const pending = useRef(new Set<number>());
  const startPage = Math.max(1, initial?.page ?? 1);
  const current = useRef(startPage); // 1-based, para callbacks
  const [page, setPage] = useState(startPage); // la misma, para pintar
  const list = useRef<FlashListRef<number[]>>(null);

  const count = source?.pages.length ?? 0;
  const spreads = useMemo(() => buildSpreads(count, view.layout), [count, view.layout]);
  const direction = view.layout === 'vertical' ? 'ltr' : view.direction;
  const display = useMemo(() => (direction === 'rtl' ? [...spreads].reverse() : spreads), [spreads, direction]);

  // --- abrir y cerrar ---------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    let opened: PageSource | null = null;
    openPageSource(book, uri)
      .then((s) => {
        if (cancelled) return s.close(current.current - 1);
        opened = s;
        const total = s.pages.length;
        current.current = Math.min(current.current, total);
        setPage(current.current);
        setSource(s);
        onToc(
          comicChapters(s.pages).map<TocItem>((c, i) => ({ id: `ch-${i}`, label: c.label, depth: c.depth, page: c.page })),
        );
        onPosition({ page: current.current, totalPages: total, percentage: percentageFromPage(current.current, total) });
      })
      .catch((e) => !cancelled && onError(describeOpenError(e)));
    return () => {
      cancelled = true;
      opened?.close(current.current - 1);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);

  // --- páginas: extraer bajo demanda y liberar las lejanas ------------------------------
  const request = useCallback(
    (index: number) => {
      if (!source || index < 0 || index >= source.pages.length || pending.current.has(index)) return;
      pending.current.add(index);
      source
        .uriFor(index)
        .then((u) => setState((s) => ({ ...s, uris: { ...s.uris, [index]: u } })))
        .catch((e) => {
          console.warn('[comic] página no disponible', index, e);
          setState((s) => ({ ...s, failed: { ...s.failed, [index]: true } }));
        });
    },
    [source],
  );

  const releaseFar = useCallback(
    (centerIndex: number) => {
      if (!source) return;
      const far = [...pending.current].filter((i) => Math.abs(i - centerIndex) > KEEP_WINDOW);
      if (!far.length) return;
      far.forEach((i) => pending.current.delete(i));
      source.release(far);
      setState((s) => {
        const uris = { ...s.uris };
        far.forEach((i) => delete uris[i]);
        return { ...s, uris };
      });
    },
    [source],
  );

  const prefetchAround = useCallback(
    (pageIndex: number) => {
      const unit = spreadIndexOf(spreads, pageIndex);
      for (let u = unit - PREFETCH; u <= unit + PREFETCH; u++) spreads[u]?.forEach(request);
    },
    [spreads, request],
  );

  useEffect(() => {
    if (source) prefetchAround(current.current - 1);
  }, [source, prefetchAround]);

  // --- navegación ---------------------------------------------------------------------
  const nav = useRef({ spreads, direction, display });
  useEffect(() => {
    nav.current = { spreads, direction, display };
  });

  const goToPageIndex = useCallback((pageIndex: number, animated: boolean) => {
    const { spreads: s, direction: d } = nav.current;
    if (!s.length) return;
    const unit = spreadIndexOf(s, Math.max(0, pageIndex));
    list.current?.scrollToIndex({ index: toDisplayIndex(unit, s.length, d), animated });
  }, []);

  useImperativeHandle(ref, () => {
    const step = (delta: number) => {
      const s = nav.current.spreads;
      const unit = spreadIndexOf(s, current.current - 1) + delta;
      if (unit < 0 || unit >= s.length) return;
      goToPageIndex(s[unit][0], true);
    };
    return {
      goToPage: (page) => goToPageIndex(Math.round(page) - 1, false),
      next: () => step(1),
      prev: () => step(-1),
      goToTocItem: (item) => item.page && goToPageIndex(item.page - 1, false),
      goToSearchHit: (hit) => hit.page && goToPageIndex(hit.page - 1, false),
      goToAnnotation: (a) => a.page && goToPageIndex(a.page - 1, false),
      openOverview: () => setOverview(true),
    };
  }, [goToPageIndex]);

  const callbacks = useRef({ onPosition, prefetchAround, releaseFar, overview });
  useEffect(() => {
    callbacks.current = { onPosition, prefetchAround, releaseFar, overview };
  });

  const onViewable = useCallback(({ viewableItems }: { viewableItems: ViewToken<number[]>[] }) => {
    const first = viewableItems.find((v) => v.isViewable && v.index != null);
    if (first?.index == null) return;
    const { spreads: s, direction: d } = nav.current;
    const unit = s[toDisplayIndex(first.index, s.length, d)];
    if (!unit) return;
    // En doble página, la posición es la última página visible (llegar al final = terminado)
    const page = unit[unit.length - 1] + 1;
    if (page === current.current) return;
    current.current = page;
    setPage(page);
    const total = s.reduce((n, u) => n + u.length, 0);
    const cb = callbacks.current;
    cb.prefetchAround(page - 1);
    if (!cb.overview) cb.releaseFar(page - 1);
    cb.onPosition({ page, totalPages: total, percentage: percentageFromPage(page, total), atEnd: page >= total });
  }, []);

  const onAspect = useCallback((index: number, aspect: number) => {
    setState((s) => (s.aspects[index] === aspect ? s : { ...s, aspects: { ...s.aspects, [index]: aspect } }));
  }, []);

  // --- render ---------------------------------------------------------------------------
  if (!source || !size) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.background }} onLayout={onLayout} className="items-center justify-center">
        <ActivityIndicator color={theme.accent} />
      </View>
    );
  }

  const { width, height } = size;
  const vertical = view.layout === 'vertical';
  const initialUnit = spreadIndexOf(spreads, page - 1);

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }} onLayout={onLayout}>
      <FlashList
        // Cambiar el modo, el sentido o el tamaño recoloca la lista en la página actual
        key={`${view.layout}-${direction}-${view.fit}-${view.rotation}-${width}x${height}`}
        ref={list}
        data={display}
        horizontal={!vertical}
        pagingEnabled={!vertical}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={vertical}
        keyExtractor={(unit) => unit.join('-')}
        initialScrollIndex={toDisplayIndex(initialUnit, display.length, direction)}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ viewAreaCoveragePercentThreshold: 50 }}
        extraData={`${view.trim}|${Object.keys(state.uris).length}|${Object.keys(state.aspects).length}|${Object.keys(state.failed).length}`}
        renderItem={({ item: unit }) => {
          if (vertical) {
            const index = unit[0];
            const itemHeight = verticalItemHeight(width, state.aspects[index] ?? null, view.rotation);
            return (
              <PageView
                index={index}
                width={width}
                height={itemHeight}
                fit="page"
                view={view}
                state={state}
                theme={theme}
                onTap={onTap}
                onNeed={request}
                onAspect={onAspect}
              />
            );
          }
          if (unit.length === 2) {
            return (
              <View style={{ width, height }} className="flex-row">
                {visualOrder(unit, direction).map((index) => (
                  <PageView
                    key={index}
                    index={index}
                    width={width / 2}
                    height={height}
                    fit="page"
                    view={view}
                    state={state}
                    theme={theme}
                    onTap={onTap}
                    onNeed={request}
                    onAspect={onAspect}
                  />
                ))}
              </View>
            );
          }
          return (
            <PageView
              index={unit[0]}
              width={width}
              height={height}
              fit={view.layout === 'single' ? view.fit : 'page'}
              view={view}
              state={state}
              theme={theme}
              onTap={onTap}
              onNeed={request}
              onAspect={onAspect}
            />
          );
        }}
      />

      <Overview
        visible={overview}
        count={count}
        currentIndex={page - 1}
        state={state}
        theme={theme}
        onNeed={request}
        onAspect={onAspect}
        onSelect={(index) => {
          setOverview(false);
          goToPageIndex(index, false);
          releaseFar(index);
        }}
        onClose={() => {
          setOverview(false);
          releaseFar(page - 1);
        }}
      />
    </View>
  );
}

type PageViewProps = {
  index: number;
  width: number;
  height: number;
  fit: PageFit;
  view: ComicView;
  state: PageState;
  theme: ReaderTheme;
  onTap: (pageX: number | null) => void;
  onNeed: (index: number) => void;
  onAspect: (index: number, aspect: number) => void;
};

/** Una página: ajuste, recorte de márgenes y rotación. */
const PageView = memo(function PageView({
  index,
  width,
  height,
  fit,
  view,
  state,
  theme,
  onTap,
  onNeed,
  onAspect,
}: PageViewProps) {
  const uri = state.uris[index];
  const failed = state.failed[index];
  useEffect(() => {
    if (!uri && !failed) onNeed(index);
  }, [uri, failed, index, onNeed]);

  const box = pageBox(width, height, state.aspects[index] ?? null, fit, view.rotation as PageRotation);
  const scale = trimScale(view.trim);

  const page = (
    <Pressable
      onPress={(e) => onTap(e.nativeEvent.pageX)}
      style={{ width: box.boxWidth, height: box.boxHeight }}
      className="items-center justify-center overflow-hidden"
      accessibilityLabel={`Página ${index + 1}`}>
      {uri ? (
        <Image
          source={{ uri }}
          style={{
            width: box.imageWidth,
            height: box.imageHeight,
            transform: [{ rotate: `${view.rotation}deg` }, { scale }],
          }}
          contentFit="contain"
          cachePolicy="memory"
          recyclingKey={uri}
          onLoad={(e) => e.source.width > 0 && onAspect(index, e.source.height / e.source.width)}
        />
      ) : failed ? (
        <Text style={{ color: theme.muted }} className="px-8 text-center text-sm">
          No se pudo leer la página {index + 1}.
        </Text>
      ) : (
        <ActivityIndicator color={theme.accent} />
      )}
    </Pressable>
  );

  if (!box.scrolls) return page;
  // Ajuste a lo ancho con una página más alta que la pantalla: se desplaza en vertical
  return (
    <ScrollView style={{ width, height }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
      {page}
    </ScrollView>
  );
});

function Overview({
  visible,
  count,
  currentIndex,
  state,
  theme,
  onNeed,
  onAspect,
  onSelect,
  onClose,
}: {
  visible: boolean;
  count: number;
  currentIndex: number;
  state: PageState;
  theme: ReaderTheme;
  onNeed: (index: number) => void;
  onAspect: (index: number, aspect: number) => void;
  onSelect: (index: number) => void;
  onClose: () => void;
}) {
  const [cell, setCell] = useState(0);
  const indices = useMemo(() => Array.from({ length: count }, (_, i) => i), [count]);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
        <View className="flex-row items-center justify-between px-4 py-2">
          <Text style={{ color: theme.text }} className="text-lg font-semibold">
            Páginas · {count}
          </Text>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Cerrar vista rápida" className="p-2">
            <X size={24} color={theme.text} />
          </Pressable>
        </View>
        <View style={{ flex: 1 }} onLayout={(e) => setCell(Math.floor((e.nativeEvent.layout.width - 16) / OVERVIEW_COLUMNS))}>
          {cell > 0 ? (
            <FlashList
              data={indices}
              numColumns={OVERVIEW_COLUMNS}
              keyExtractor={(i) => String(i)}
              initialScrollIndex={Math.max(0, currentIndex)}
              contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 24 }}
              extraData={`${Object.keys(state.uris).length}|${state.failed[currentIndex] ? 1 : 0}`}
              renderItem={({ item: index }) => (
                <Pressable
                  onPress={() => onSelect(index)}
                  accessibilityRole="button"
                  accessibilityLabel={`Ir a la página ${index + 1}`}
                  style={{ width: cell, padding: 4 }}>
                  <View
                    style={{
                      height: cell * 1.42,
                      borderColor: index === currentIndex ? theme.accent : theme.chromeBorder,
                    }}
                    className="items-center justify-center overflow-hidden rounded-md border-2">
                    <Thumb index={index} state={state} theme={theme} onNeed={onNeed} onAspect={onAspect} />
                  </View>
                  <Text style={{ color: index === currentIndex ? theme.accent : theme.muted }} className="mt-1 text-center text-xs">
                    {index + 1}
                  </Text>
                </Pressable>
              )}
            />
          ) : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function Thumb({
  index,
  state,
  theme,
  onNeed,
  onAspect,
}: {
  index: number;
  state: PageState;
  theme: ReaderTheme;
  onNeed: (index: number) => void;
  onAspect: (index: number, aspect: number) => void;
}) {
  const uri = state.uris[index];
  useEffect(() => {
    if (!uri && !state.failed[index]) onNeed(index);
  }, [uri, index, state.failed, onNeed]);
  if (!uri) return state.failed[index] ? null : <ActivityIndicator color={theme.accent} />;
  return (
    <Image
      source={{ uri }}
      style={{ width: '100%', height: '100%' }}
      contentFit="cover"
      recyclingKey={uri}
      onLoad={(e) => e.source.width > 0 && onAspect(index, e.source.height / e.source.width)}
    />
  );
}
