import { MessageSquareText, X } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HIGHLIGHT_COLORS, type HighlightColor } from '@/db/schema';

import { HIGHLIGHT_FILL, type ReaderTheme } from '../theme/reader-themes.ts';

type Props = {
  theme: ReaderTheme;
  /** PDF: la cita se guarda pero no se dibuja; se muestra "Guardar cita" en vez de colores. */
  canDraw: boolean;
  onHighlight: (color: HighlightColor) => void;
  onNote: () => void;
  onDismiss: () => void;
};

/** Barra que aparece al seleccionar texto: subrayar en 4 colores o añadir nota. */
export function SelectionToolbar({ theme, canDraw, onHighlight, onNote, onDismiss }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <Animated.View
      entering={FadeInDown.duration(160)}
      exiting={FadeOutDown.duration(120)}
      style={{
        bottom: insets.bottom + 16,
        backgroundColor: theme.chrome,
        borderColor: theme.chromeBorder,
      }}
      className="absolute left-4 right-4 flex-row items-center justify-between rounded-2xl border px-3 py-2 shadow-lg">
      {canDraw ? (
        <View className="flex-row gap-3">
          {HIGHLIGHT_COLORS.map((c) => (
            <Pressable
              key={c}
              onPress={() => onHighlight(c)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`Subrayar en ${COLOR_NAMES[c]}`}
              style={{ backgroundColor: HIGHLIGHT_FILL[c] }}
              className="h-8 w-8 rounded-full"
            />
          ))}
        </View>
      ) : (
        <Pressable onPress={() => onHighlight('yellow')} accessibilityRole="button" className="px-2 py-1.5">
          <Text style={{ color: theme.accent }} className="text-[15px] font-semibold">
            Guardar cita
          </Text>
        </Pressable>
      )}
      <View className="flex-row items-center gap-1">
        <Pressable
          onPress={onNote}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Añadir nota"
          className="flex-row items-center gap-1.5 rounded-full px-3 py-1.5">
          <MessageSquareText size={18} color={theme.text} />
          <Text style={{ color: theme.text }} className="text-sm">
            Nota
          </Text>
        </Pressable>
        <Pressable onPress={onDismiss} hitSlop={8} accessibilityRole="button" accessibilityLabel="Cancelar selección">
          <X size={18} color={theme.muted} />
        </Pressable>
      </View>
    </Animated.View>
  );
}

const COLOR_NAMES: Record<HighlightColor, string> = {
  yellow: 'amarillo',
  green: 'verde',
  blue: 'azul',
  pink: 'rosa',
};
