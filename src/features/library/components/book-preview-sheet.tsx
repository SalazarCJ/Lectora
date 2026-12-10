import { Image } from 'expo-image';
import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import Animated, { Easing, ReduceMotion, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Line, Polygon } from 'react-native-svg';

import {
  lastReadLabelOf,
  type LibraryItem,
  percentOf,
  readingStateOf,
  resumePageOf,
  totalPagesOf,
} from '../selectors/library-selectors.ts';
import { TypographicCover } from './typographic-cover.tsx';

const RIBBON = '#B4532A';
const COVER_WIDTH = 84;

type Props = {
  item: LibraryItem | null;
  dark: boolean;
  onRead: (item: LibraryItem) => void;
  onClose: () => void;
};

const SHEET_IN = SlideInDown.duration(280).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System);

/**
 * Vista previa al tocar un libro: dónde se quedó el lector y cuánto lleva leído.
 * El progreso se dibuja como el canto de un libro cerrado, con la cinta marcando la página.
 */
export function BookPreviewSheet({ item, dark, onRead, onClose }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={!!item}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}>
      <View className="flex-1 justify-end">
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Cerrar vista previa"
          className="absolute inset-0 bg-black/40"
        />
        {item ? (
          <Animated.View
            entering={SHEET_IN}
            style={{ paddingBottom: insets.bottom + 20 }}
            className="rounded-t-[28px] bg-paper px-6 pt-3 dark:bg-[#1A1918]">
            <View className="mb-5 h-1 w-9 self-center rounded-full bg-black/15 dark:bg-white/15" />
            <SheetContent item={item} dark={dark} onRead={onRead} />
          </Animated.View>
        ) : null}
      </View>
    </Modal>
  );
}

function SheetContent({ item, dark, onRead }: { item: LibraryItem; dark: boolean; onRead: (item: LibraryItem) => void }) {
  const state = readingStateOf(item);
  const percent = percentOf(item);
  const resume = resumePageOf(item);
  const total = totalPagesOf(item);
  const lastRead = lastReadLabelOf(item);
  const remaining = resume?.total ? resume.total - resume.page : null;

  const headline = state === 'finished' ? 'Terminado' : resume ? `Página ${resume.page}` : 'Sin empezar';
  const headlineAside = state === 'reading' && resume?.total ? `de ${resume.total}` : null;

  const footLeft = state === 'unread' ? (total ? `${total} páginas` : null) : `${percent}% leído`;
  const footRight =
    state === 'finished'
      ? total
        ? `${total} páginas`
        : null
      : remaining != null && remaining > 0
        ? `Quedan ${remaining} ${remaining === 1 ? 'página' : 'páginas'}`
        : null;

  const a11y =
    state === 'finished'
      ? 'Libro terminado'
      : resume
        ? `Te quedaste en la página ${resume.page}${resume.total ? ` de ${resume.total}` : ''}. ${percent}% leído`
        : 'Aún no lo has empezado';

  const actionLabel =
    state === 'finished' ? 'Leer de nuevo' : state === 'reading' ? 'Continuar leyendo' : 'Empezar a leer';

  return (
    <View>
      {/* Libro */}
      <View className="flex-row gap-4">
        <View
          style={{ width: COVER_WIDTH, height: COVER_WIDTH * 1.5 }}
          className="overflow-hidden rounded-[3px] bg-black/5 dark:bg-white/5">
          {item.coverPath ? (
            <Image
              source={{ uri: item.coverPath }}
              style={{ width: COVER_WIDTH, height: COVER_WIDTH * 1.5 }}
              contentFit="cover"
              cachePolicy="memory"
            />
          ) : (
            <TypographicCover title={item.title} author={item.author} format={item.format} width={COVER_WIDTH} />
          )}
        </View>
        <View className="flex-1 justify-center gap-1.5">
          <Text
            numberOfLines={3}
            accessibilityRole="header"
            className="font-serif text-[21px] font-semibold leading-[26px] text-ink dark:text-ink-dark">
            {item.title}
          </Text>
          {item.author ? (
            <Text numberOfLines={1} className="text-[15px] text-ink-muted">
              {item.author}
            </Text>
          ) : null}
          {lastRead ? (
            <Text className="text-[13px] text-ink-muted">Leído por última vez: {lastRead.toLowerCase()}</Text>
          ) : null}
        </View>
      </View>

      {/* Dónde se quedó */}
      <View accessible accessibilityLabel={a11y} className="mt-7">
        <View className="flex-row items-baseline gap-2">
          <Text
            style={TABULAR}
            className="font-serif text-[34px] font-semibold leading-[40px] text-ink dark:text-ink-dark">
            {headline}
          </Text>
          {headlineAside ? (
            <Text style={TABULAR} className="font-serif text-xl text-ink-muted">
              {headlineAside}
            </Text>
          ) : null}
        </View>

        <ForeEdge
          fraction={state === 'finished' ? 1 : state === 'unread' ? 0 : percent / 100}
          showRibbon={state !== 'unread'}
          dark={dark}
        />

        {footLeft || footRight ? (
          <View className="mt-2 flex-row justify-between">
            <Text style={TABULAR} className="text-[13px] text-ink-muted">
              {footLeft}
            </Text>
            <Text style={TABULAR} className="text-[13px] text-ink-muted">
              {footRight}
            </Text>
          </View>
        ) : null}
      </View>

      {item.isMissing ? (
        <View className="mt-7 gap-1 rounded-2xl bg-red-50 p-4 dark:bg-red-950/40" accessibilityLiveRegion="polite">
          <Text className="text-[15px] font-semibold text-red-900 dark:text-red-200">Archivo eliminado</Text>
          <Text className="text-[14px] leading-[20px] text-red-900/80 dark:text-red-200/80">
            Se movió o se eliminó del teléfono, así que no se puede abrir. Si lo vuelves a poner en una carpeta
            escaneada y escaneas de nuevo, recuperas tu progreso.
          </Text>
        </View>
      ) : (
        <Pressable
          onPress={() => onRead(item)}
          accessibilityRole="button"
          className="mt-7 items-center rounded-2xl bg-ink py-4 active:opacity-80 dark:bg-ink-dark">
          <Text className="text-base font-semibold text-paper dark:text-paper-dark">{actionLabel}</Text>
        </Pressable>
      )}
    </View>
  );
}

const TABULAR = { fontVariant: ['tabular-nums' as const] };

const EDGE_HEIGHT = 34;
const RIBBON_OVERHANG = 10;
const LINE_GAP = 4;
const RIBBON_WIDTH = 8;

/**
 * El canto de un libro visto de lado: una línea por "hoja". Las hojas leídas se ven más
 * oscuras y la cinta de lectura asoma en la página donde se quedó.
 */
function ForeEdge({ fraction, showRibbon, dark }: { fraction: number; showRibbon: boolean; dark: boolean }) {
  const [width, setWidth] = useState(0);
  const readColor = dark ? '#8C857B' : '#6B6359';
  const unreadColor = dark ? '#3A3631' : '#D9D0C1';

  const half = RIBBON_WIDTH / 2;
  const usable = Math.max(0, width - RIBBON_WIDTH);
  const count = Math.floor(usable / LINE_GAP) + 1;
  const at = half + usable * Math.min(1, Math.max(0, fraction));
  const top = RIBBON_OVERHANG / 2; // la cinta sobresale un poco por arriba
  const height = EDGE_HEIGHT + RIBBON_OVERHANG;

  return (
    <View
      onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))}
      style={{ height }}
      className="mt-3"
      importantForAccessibility="no-hide-descendants">
      {width > 0 ? (
        <Svg width={width} height={height}>
          {Array.from({ length: count }, (_, i) => {
            const x = half + i * LINE_GAP;
            return (
              <Line
                key={i}
                x1={x}
                x2={x}
                y1={top}
                y2={EDGE_HEIGHT}
                stroke={showRibbon && x <= at ? readColor : unreadColor}
                strokeWidth={1.25}
              />
            );
          })}
          {showRibbon ? (
            // Cinta con punta en cola de golondrina
            <Polygon
              points={`${at - half},0 ${at + half},0 ${at + half},${height} ${at},${height - 5} ${at - half},${height}`}
              fill={RIBBON}
            />
          ) : null}
        </Svg>
      ) : null}
    </View>
  );
}
