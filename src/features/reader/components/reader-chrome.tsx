import { Host, Slider } from '@expo/ui';
import { router } from 'expo-router';
import {
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  Headphones,
  Moon,
  Search,
  SlidersHorizontal,
  TableOfContents,
  Type,
} from 'lucide-react-native';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideInUp, SlideOutDown, SlideOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type EngineCapabilities } from '../engines/types.ts';
import { type SleepTimer } from '../services/ergonomics.ts';
import { type ReaderPosition } from '../services/progress-math.ts';
import { type ReaderTheme } from '../theme/reader-themes.ts';
import { SleepCountdown } from './sleep-timer.tsx';

type Props = {
  visible: boolean;
  title: string;
  position: ReaderPosition | null;
  theme: ReaderTheme;
  capabilities: EngineCapabilities;
  bookmarked: boolean;
  /** Panel de apariencia (tema, brillo, tipografía), ya montado por la pantalla. */
  appearance: ReactNode;
  /** Panel del temporizador de sueño, ya montado por la pantalla. */
  sleepPanel: ReactNode;
  /** Panel "Vista" (páginas, sentido, recorte, rotación, orientación), ya montado. */
  viewPanel: ReactNode;
  sleepTimer: SleepTimer | null;
  onToggleBookmark: () => void;
  onOpenNavigation: () => void;
  onOpenSearch: () => void;
  onStartSpeech: () => void;
  onJumpToPage: (page: number) => void;
};

/**
 * Menú flotante del lector (aparece al tocar la página).
 * Arriba: volver, título, marcador, búsqueda, índice. Abajo: deslizador de páginas,
 * progreso, apariencia (Aa) y lectura en voz alta.
 */
export function ReaderChrome({
  visible,
  title,
  position,
  theme,
  capabilities,
  bookmarked,
  appearance,
  sleepPanel,
  viewPanel,
  sleepTimer,
  onToggleBookmark,
  onOpenNavigation,
  onOpenSearch,
  onStartSpeech,
  onJumpToPage,
}: Props) {
  const insets = useSafeAreaInsets();
  const [panel, setPanel] = useState<'none' | 'appearance' | 'sleep' | 'view'>('none');
  const [dragPage, setDragPage] = useState<number | null>(null);
  const jumpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (jumpTimer.current) clearTimeout(jumpTimer.current);
  }, []);

  if (!visible) return null;

  const total = position?.totalPages ?? null;
  const shownPage = dragPage ?? position?.page ?? 1;
  const percent = Math.round(position?.percentage ?? 0);
  const pageLabel = total ? `Pág. ${shownPage} de ${total}` : position ? `Pág. ${shownPage}` : '';

  // El deslizador informa en continuo: se salta 250 ms después de soltar/parar
  const onSlide = (v: number) => {
    const page = Math.round(v);
    setDragPage(page);
    if (jumpTimer.current) clearTimeout(jumpTimer.current);
    jumpTimer.current = setTimeout(() => {
      onJumpToPage(page);
      setDragPage(null);
    }, 250);
  };

  const barStyle = { backgroundColor: theme.chrome, borderColor: theme.chromeBorder };

  return (
    <>
      <Animated.View
        entering={SlideInUp.duration(180)}
        exiting={SlideOutUp.duration(150)}
        style={[barStyle, { paddingTop: insets.top }]}
        className="absolute left-0 right-0 top-0 flex-row items-center border-b px-1 pb-1">
        <IconButton label="Volver a la biblioteca" onPress={() => router.back()}>
          <ChevronLeft size={24} color={theme.accent} />
        </IconButton>
        <Text numberOfLines={1} style={{ color: theme.text }} className="flex-1 px-1 text-base font-semibold">
          {title}
        </Text>
        <IconButton label={bookmarked ? 'Quitar marcador' : 'Añadir marcador'} onPress={onToggleBookmark}>
          {bookmarked ? (
            <BookmarkCheck size={22} color={theme.accent} fill={theme.accent} />
          ) : (
            <Bookmark size={22} color={theme.text} />
          )}
        </IconButton>
        {capabilities.search ? (
          <IconButton label="Buscar en el libro" onPress={onOpenSearch}>
            <Search size={22} color={theme.text} />
          </IconButton>
        ) : null}
        <IconButton label="Índice, marcadores y notas" onPress={onOpenNavigation}>
          <TableOfContents size={22} color={theme.text} />
        </IconButton>
      </Animated.View>

      <Animated.View
        entering={SlideInDown.duration(180)}
        exiting={SlideOutDown.duration(150)}
        style={[barStyle, { paddingBottom: insets.bottom + 6 }]}
        className="absolute bottom-0 left-0 right-0 gap-2 border-t px-5 pt-3">
        {panel === 'appearance' ? (
          <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(100)} className="pb-2">
            {appearance}
          </Animated.View>
        ) : null}
        {panel === 'sleep' ? (
          <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(100)} className="pb-2">
            {sleepPanel}
          </Animated.View>
        ) : null}
        {panel === 'view' ? (
          <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(100)} className="pb-2">
            {viewPanel}
          </Animated.View>
        ) : null}

        {total && total > 1 ? (
          <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
            <Slider value={shownPage} min={1} max={total} step={1} onValueChange={onSlide} />
          </Host>
        ) : (
          <View className="h-1 overflow-hidden rounded-full" style={{ backgroundColor: theme.chromeBorder }}>
            <View className="h-1" style={{ width: `${percent}%`, backgroundColor: theme.accent }} />
          </View>
        )}

        <View className="flex-row items-center justify-between">
          <Text style={{ color: theme.muted }} className="text-sm" accessibilityLiveRegion="polite">
            {pageLabel}
            {pageLabel ? ' · ' : ''}
            {percent}%
          </Text>
          <View className="flex-row items-center">
            <Pressable
              onPress={() => setPanel((p) => (p === 'sleep' ? 'none' : 'sleep'))}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={sleepTimer ? 'Temporizador de sueño activo' : 'Temporizador de sueño'}
              accessibilityState={{ expanded: panel === 'sleep' }}
              className="flex-row items-center gap-1 rounded-full p-2.5">
              <Moon
                size={22}
                color={sleepTimer || panel === 'sleep' ? theme.accent : theme.text}
                fill={sleepTimer ? theme.accent : 'none'}
              />
              {sleepTimer?.kind === 'time' ? <SleepCountdown endsAt={sleepTimer.endsAt} color={theme.accent} /> : null}
            </Pressable>
            <IconButton
              label="Vista: páginas, sentido de lectura, recorte, rotación y orientación"
              expanded={panel === 'view'}
              onPress={() => setPanel((p) => (p === 'view' ? 'none' : 'view'))}>
              <SlidersHorizontal size={22} color={panel === 'view' ? theme.accent : theme.text} />
            </IconButton>
            {capabilities.speech ? (
              <IconButton label="Escuchar (texto a voz)" onPress={onStartSpeech}>
                <Headphones size={22} color={theme.text} />
              </IconButton>
            ) : null}
            <IconButton
              label="Apariencia: tema, brillo y letra"
              expanded={panel === 'appearance'}
              onPress={() => setPanel((p) => (p === 'appearance' ? 'none' : 'appearance'))}>
              <Type size={22} color={panel === 'appearance' ? theme.accent : theme.text} />
            </IconButton>
          </View>
        </View>
      </Animated.View>
    </>
  );
}

function IconButton({
  children,
  label,
  onPress,
  expanded,
}: {
  children: ReactNode;
  label: string;
  onPress: () => void;
  expanded?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={expanded != null ? { expanded } : undefined}
      className="rounded-full p-2.5">
      {children}
    </Pressable>
  );
}
