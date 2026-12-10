import { Image } from 'expo-image';
import { Heart } from 'lucide-react-native';
import { memo } from 'react';
import { Pressable, Text, View } from 'react-native';

import { formatLabel } from '../parsers/formats.ts';
import { type LibraryItem, pageLabelOf, percentOf, readingStateOf } from '../selectors/library-selectors.ts';
import { TypographicCover } from './typographic-cover.tsx';

type Props = {
  item: LibraryItem;
  width: number;
  onPress: (item: LibraryItem) => void;
  onLongPress: (item: LibraryItem) => void;
};

const ACCENT = '#B4532A';

export const BookCard = memo(function BookCard({ item, width, onPress, onLongPress }: Props) {
  const state = readingStateOf(item);
  const percent = percentOf(item);
  const pageLabel = pageLabelOf(item);
  const coverHeight = width * 1.5;
  const compact = width < 130;

  const a11y = [
    item.title,
    item.author,
    formatLabel(item.format),
    state === 'finished' ? 'terminado' : state === 'reading' ? `${percent}% leído` : 'sin empezar',
    pageLabel,
    item.isFavorite ? 'favorito' : null,
    item.isMissing ? 'archivo eliminado, no se puede abrir' : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Pressable
      onPress={() => onPress(item)}
      onLongPress={() => onLongPress(item)}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityHint="Toca para ver tu progreso. Mantén pulsado para más opciones"
      style={{ width }}
      className={`gap-2 active:opacity-80 ${item.isMissing ? 'opacity-40' : ''}`}>
      {/* Portada */}
      <View
        style={{ width, height: coverHeight }}
        className="overflow-hidden rounded-md bg-black/5 shadow-sm dark:bg-white/5">
        {item.coverPath ? (
          <Image
            source={{ uri: item.coverPath }}
            style={{ width, height: coverHeight }}
            contentFit="cover"
            cachePolicy="memory"
            recyclingKey={item.id}
            transition={120}
          />
        ) : item.coverKind === 'pending' ? null : (
          <TypographicCover title={item.title} author={item.author} format={item.format} width={width} />
        )}

        {/* Formato */}
        <View className="absolute left-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5">
          <Text className="text-[9px] font-bold uppercase tracking-wider text-white">{formatLabel(item.format)}</Text>
        </View>

        {item.isFavorite ? (
          <View className="absolute right-1.5 top-1.5 rounded-full bg-black/60 p-1">
            <Heart size={10} color="#fff" fill="#fff" />
          </View>
        ) : null}

        {/* Barra de progreso sobre el borde inferior de la portada */}
        {state !== 'unread' ? (
          <View className="absolute bottom-0 left-0 right-0 h-1 bg-black/30">
            <View style={{ width: `${percent}%`, backgroundColor: ACCENT }} className="h-1" />
          </View>
        ) : null}
      </View>

      {/* Texto */}
      <View className="gap-0.5">
        <Text numberOfLines={2} className="text-[13px] font-semibold leading-4 text-ink dark:text-ink-dark">
          {item.title}
        </Text>
        {item.author ? (
          <Text numberOfLines={1} className="text-xs text-ink-muted">
            {item.author}
          </Text>
        ) : null}

        <Text
          numberOfLines={1}
          className={`mt-0.5 text-xs font-semibold ${
            item.isMissing ? 'text-red-700 dark:text-red-300' : state === 'unread' ? 'text-ink-muted' : 'text-accent'
          }`}>
          {item.isMissing
            ? 'Archivo eliminado'
            : state === 'finished'
              ? 'Terminado'
              : state === 'reading'
                ? `${percent}%`
                : 'Nuevo'}
        </Text>
        {pageLabel && !compact ? (
          <Text numberOfLines={1} className="text-[11px] text-ink-muted">
            {pageLabel}
          </Text>
        ) : pageLabel ? (
          <Text numberOfLines={1} className="text-[10px] text-ink-muted">
            {pageLabel.replace('Pág. ', 'P. ')}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
});
