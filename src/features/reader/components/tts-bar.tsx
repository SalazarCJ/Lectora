import { Pause, Play, Square } from 'lucide-react-native';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type TtsState } from '../hooks/use-tts.ts';
import { SPEECH_RATES } from '../store/reader-prefs.ts';
import { type ReaderTheme } from '../theme/reader-themes.ts';

type Props = {
  theme: ReaderTheme;
  state: TtsState;
  rate: number;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onRate: (r: number) => void;
};

/** Mini reproductor de TTS: queda visible aunque se oculte el menú, para no perderlo. */
export function TtsBar({ theme, state, rate, onPause, onResume, onStop, onRate }: Props) {
  const insets = useSafeAreaInsets();
  if (state === 'idle') return null;

  return (
    <Animated.View
      entering={FadeInUp.duration(160)}
      exiting={FadeOutUp.duration(120)}
      style={{ top: insets.top + 64, backgroundColor: theme.chrome, borderColor: theme.chromeBorder }}
      className="absolute left-4 right-4 flex-row items-center gap-2 rounded-2xl border px-3 py-2 shadow-lg"
      accessibilityLabel="Lectura en voz alta">
      {state === 'loading' ? (
        <View className="h-9 w-9 items-center justify-center">
          <ActivityIndicator color={theme.accent} />
        </View>
      ) : (
        <Pressable
          onPress={state === 'speaking' ? onPause : onResume}
          accessibilityRole="button"
          accessibilityLabel={state === 'speaking' ? 'Pausar' : 'Reanudar'}
          style={{ backgroundColor: theme.accent }}
          className="h-9 w-9 items-center justify-center rounded-full">
          {state === 'speaking' ? <Pause size={18} color="#fff" fill="#fff" /> : <Play size={18} color="#fff" fill="#fff" />}
        </Pressable>
      )}

      <View className="flex-1 flex-row justify-center gap-1">
        {SPEECH_RATES.map((r) => (
          <Pressable
            key={r}
            onPress={() => onRate(r)}
            accessibilityRole="radio"
            accessibilityState={{ selected: r === rate }}
            accessibilityLabel={`Velocidad ${r}`}
            style={{ backgroundColor: r === rate ? theme.selection : 'transparent' }}
            className="rounded-full px-2 py-1">
            <Text style={{ color: r === rate ? theme.accent : theme.muted }} className="text-xs font-semibold">
              {r}×
            </Text>
          </Pressable>
        ))}
      </View>

      <Pressable onPress={onStop} hitSlop={8} accessibilityRole="button" accessibilityLabel="Detener lectura">
        <Square size={18} color={theme.text} />
      </Pressable>
    </Animated.View>
  );
}
