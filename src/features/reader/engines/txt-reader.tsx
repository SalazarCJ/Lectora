import { FlashList, type FlashListRef, type ViewToken } from '@shopify/flash-list';
import { File } from 'expo-file-system';
import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { decodeText } from '@/features/library/parsers/text-encoding';

import { paginateText, percentageFromPage } from '../services/progress-math.ts';
import { buildTxtToc, searchPages } from '../services/reader-tools.ts';
import { type Typography } from '../store/reader-prefs.ts';
import { type ReaderEngineProps } from './types.ts';

const CHARS_PER_PAGE = 1800;
const BASE_FONT_SIZE = 18;

/**
 * TXT en desplazamiento continuo. El texto se divide en "páginas" de ~1800 caracteres
 * (cortando en párrafos), así "Pág. X de Y" es la misma en todos los dispositivos sea
 * cual sea el tamaño de pantalla o de letra.
 */
export function TxtReader({
  uri,
  initial,
  theme,
  typography,
  onPosition,
  onToc,
  onToggleChrome,
  onError,
  ref,
}: ReaderEngineProps) {
  const insets = useSafeAreaInsets();
  const [pages, setPages] = useState<string[] | null>(null);
  const list = useRef<FlashListRef<string>>(null);
  const current = useRef(initial?.page ?? 1);
  const speechPage = useRef(1);

  useEffect(() => {
    let cancelled = false;
    new File(uri)
      .bytes()
      .then((bytes) => {
        if (cancelled) return;
        const p = paginateText(decodeText(bytes), CHARS_PER_PAGE);
        setPages(p);
        onToc(buildTxtToc(p).map((e, i) => ({ id: String(i), label: e.label, depth: 0, page: e.page })));
        const page = Math.min(current.current, p.length);
        onPosition({ page, totalPages: p.length, percentage: percentageFromPage(page, p.length) });
      })
      .catch((e) => onError(`No se pudo leer el archivo: ${String(e)}`));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);

  const pagesRef = useRef(pages);
  const onPositionRef = useRef(onPosition);
  useEffect(() => {
    pagesRef.current = pages;
    onPositionRef.current = onPosition;
  });

  const goTo = useCallback((page: number) => {
    const total = pagesRef.current?.length ?? 0;
    if (!total) return;
    const index = Math.max(0, Math.min(total - 1, Math.round(page) - 1));
    list.current?.scrollToIndex({ index, animated: false });
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      goToPage: goTo,
      goToTocItem: (item) => item.page && goTo(item.page),
      goToSearchHit: (hit) => hit.page && goTo(hit.page),
      goToAnnotation: (a) => a.page && goTo(a.page),
      search: async (query) => searchPages(pagesRef.current ?? [], query),
      startSpeech: async () => {
        speechPage.current = current.current;
        return pagesRef.current?.[speechPage.current - 1] ?? null;
      },
      nextSpeech: async () => {
        const total = pagesRef.current?.length ?? 0;
        if (speechPage.current >= total) return null;
        speechPage.current += 1;
        goTo(speechPage.current);
        return pagesRef.current?.[speechPage.current - 1] ?? null;
      },
    }),
    [goTo],
  );

  const onViewable = useCallback(({ viewableItems }: { viewableItems: ViewToken<string>[] }) => {
    const first = viewableItems.find((v) => v.isViewable && v.index != null);
    if (!first || first.index == null || !pagesRef.current) return;
    const total = pagesRef.current.length;
    const page = first.index + 1;
    const lastVisible = viewableItems.some((v) => v.index === total - 1);
    if (page === current.current && !lastVisible) return;
    current.current = page;
    onPositionRef.current({
      page,
      totalPages: total,
      percentage: lastVisible ? 100 : percentageFromPage(page, total),
      atEnd: lastVisible,
    });
  }, []);

  if (!pages) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.background }} className="items-center justify-center">
        <ActivityIndicator color={theme.accent} />
      </View>
    );
  }

  const textStyle = nativeTextStyle(typography);

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <FlashList
        ref={list}
        data={pages}
        keyExtractor={(_, i) => String(i)}
        extraData={typography}
        initialScrollIndex={Math.max(0, Math.min(pages.length - 1, (initial?.page ?? 1) - 1))}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 10 }}
        contentContainerStyle={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 48 }}
        renderItem={({ item }) => (
          <Pressable onPress={onToggleChrome} accessible={false}>
            <Text
              selectable
              style={{
                ...textStyle,
                color: theme.text,
                paddingHorizontal: 8 + typography.margin,
                paddingBottom: textStyle.fontSize,
              }}>
              {item}
            </Text>
          </Pressable>
        )}
      />
    </View>
  );
}

/** Tipografía nativa. OpenDyslexic solo está disponible en EPUB (WebView); aquí usa Sans. */
function nativeTextStyle(t: Typography) {
  const fontSize = Math.round((BASE_FONT_SIZE * t.fontSize) / 100);
  const fontFamily =
    t.fontFamily === 'sans' || t.fontFamily === 'dyslexic'
      ? Platform.select({ ios: 'System', default: 'sans-serif' })
      : 'serif';
  return { fontSize, lineHeight: Math.round(fontSize * t.lineHeight), fontFamily };
}
