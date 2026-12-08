import { FlashList, type FlashListRef, type ViewToken } from '@shopify/flash-list';
import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { listComicPages } from '@/features/library/parsers/cbz';
import { ZipArchive } from '@/features/library/parsers/zip';
import { openFileSource, type OpenedSource } from '@/features/library/services/file-source';

import { useContainerSize } from '../hooks/use-container-size.ts';
import { percentageFromPage } from '../services/progress-math.ts';
import { type ReaderEngineProps } from './types.ts';

/** Páginas que se preparan por delante y por detrás de la actual. */
const PREFETCH = 2;

/**
 * Cómic CBZ: una página por pantalla, deslizando en horizontal. Solo se descomprimen las
 * páginas cercanas a la actual (a la caché), así un CBZ de 300 MB abre al instante.
 */
export function CbzReader({ book, uri, initial, theme, onPosition, onTap, onError, ref }: ReaderEngineProps) {
  const { size, onLayout } = useContainerSize();
  const width = size?.width ?? 0;
  const height = size?.height ?? 0;
  const [pages, setPages] = useState<string[] | null>(null);
  const [images, setImages] = useState<Record<number, string>>({});
  const archive = useRef<{ zip: ZipArchive; opened: OpenedSource } | null>(null);
  const extracting = useRef(new Set<number>());
  const current = useRef(initial?.page ?? 1);
  const [cacheDir] = useState(() => pageCacheDir(book.fingerprint));
  const list = useRef<FlashListRef<string>>(null);

  useImperativeHandle(ref, () => {
    const go = (page: number, animated = false) => {
      const total = pagesRef.current?.length ?? 0;
      if (!total) return;
      const index = Math.max(0, Math.min(total - 1, Math.round(page) - 1));
      list.current?.scrollToIndex({ index, animated });
    };
    return {
      goToPage: (page) => go(page),
      next: () => go(current.current + 1, true),
      prev: () => go(current.current - 1, true),
      goToTocItem: (item) => item.page && go(item.page),
      goToSearchHit: (hit) => hit.page && go(hit.page),
      goToAnnotation: (a) => a.page && go(a.page),
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const opened = await openFileSource(new File(uri));
        const zip = await ZipArchive.open(opened.source);
        if (cancelled) return opened.close();
        archive.current = { zip, opened };
        const list = listComicPages(zip.names);
        if (!list.length) throw new Error('el archivo no contiene imágenes');
        setPages(list);
        const page = Math.min(current.current, list.length);
        onPosition({ page, totalPages: list.length, percentage: percentageFromPage(page, list.length) });
        prefetch(page - 1, list);
      } catch (e) {
        onError(`No se pudo abrir el cómic: ${e instanceof Error ? e.message : String(e)}`);
      }
    })();
    return () => {
      cancelled = true;
      archive.current?.opened.close();
      archive.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);

  function prefetch(index: number, list = pages) {
    if (!list || !archive.current) return;
    for (let i = index - PREFETCH; i <= index + PREFETCH; i++) {
      if (i < 0 || i >= list.length || extracting.current.has(i)) continue;
      extracting.current.add(i);
      extractPage(i, list[i]);
    }
  }

  async function extractPage(index: number, name: string) {
    const ext = name.split('.').pop()?.toLowerCase() ?? 'jpg';
    const file = new File(cacheDir, `${index}.${ext}`);
    try {
      if (!file.exists) {
        const a = archive.current;
        if (!a) return;
        await file.write(await a.zip.read(name));
      }
      setImages((prev) => ({ ...prev, [index]: file.uri }));
    } catch (e) {
      extracting.current.delete(index);
      console.warn('[cbz] página no extraída', index, e);
    }
  }

  const pagesRef = useRef(pages);
  const prefetchRef = useRef(prefetch);
  const onPositionRef = useRef(onPosition);
  useEffect(() => {
    pagesRef.current = pages;
    prefetchRef.current = prefetch;
    onPositionRef.current = onPosition;
  });

  const onViewable = useCallback(({ viewableItems }: { viewableItems: ViewToken<string>[] }) => {
    const first = viewableItems.find((v) => v.isViewable && v.index != null);
    if (!first || first.index == null) return;
    const total = pagesRef.current?.length ?? 0;
    const page = first.index + 1;
    if (page === current.current) return;
    current.current = page;
    prefetchRef.current(first.index);
    onPositionRef.current({
      page,
      totalPages: total,
      percentage: percentageFromPage(page, total),
      atEnd: page >= total,
    });
  }, []);


  if (!pages) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.background }} className="items-center justify-center">
        <ActivityIndicator color={theme.accent} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }} onLayout={onLayout}>
      {size ? (
        <FlashList
          key={`${width}x${height}`} // al girar, cada página vuelve a ocupar la pantalla entera
          ref={list}
          data={pages}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={(n) => n}
          initialScrollIndex={Math.max(0, Math.min(pages.length - 1, current.current - 1))}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          extraData={images}
          renderItem={({ index }) => (
            <Pressable
                onPress={(e) => onTap(e.nativeEvent.pageX)}
                style={{ width, height }} accessibilityLabel={`Página ${index + 1}`}>
              {images[index] ? (
                <Image
                  source={{ uri: images[index] }}
                  style={{ width, height }}
                  contentFit="contain"
                  cachePolicy="memory"
                  recyclingKey={`${book.id}-${index}`}
                />
              ) : (
                <View style={{ width, height }} className="items-center justify-center">
                  <ActivityIndicator color={theme.accent} />
                </View>
              )}
            </Pressable>
          )}
        />
      ) : null}
    </View>
  );
}

/** Cómics cuyas páginas descomprimidas se conservan en caché. */
const KEEP_COMICS = 3;

function pageCacheDir(fingerprint: string): Directory {
  const root = new Directory(Paths.cache, 'cbz-pages');
  const dir = new Directory(root, fingerprint.replace(/[^a-z0-9]/gi, '_'));
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  try {
    const others = root
      .list()
      .filter((d): d is Directory => d instanceof Directory && d.uri !== dir.uri)
      .map((d) => ({ d, t: d.info().modificationTime ?? 0 }))
      .sort((a, b) => b.t - a.t);
    for (const { d } of others.slice(KEEP_COMICS - 1)) d.delete();
  } catch {
    // limpieza best-effort
  }
  return dir;
}
