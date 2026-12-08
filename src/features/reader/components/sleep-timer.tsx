import { Moon } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatRemaining, SLEEP_OPTIONS, type SleepOption, type SleepTimer } from '../services/ergonomics.ts';
import { type ReaderTheme } from '../theme/reader-themes.ts';

/** Tiempo restante; se actualiza solo a sí mismo cada segundo. */
export function SleepCountdown({ endsAt, color }: { endsAt: number; color: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <Text style={{ color, fontVariant: ['tabular-nums'] }} className="text-xs">
      {formatRemaining(endsAt - now)}
    </Text>
  );
}

/** Panel del menú del lector para elegir o quitar el temporizador. */
export function SleepPanel({
  theme,
  timer,
  canUseChapter,
  onStart,
  onCancel,
}: {
  theme: ReaderTheme;
  timer: SleepTimer | null;
  /** "Fin del capítulo" solo si el libro tiene capítulos reconocibles. */
  canUseChapter: boolean;
  onStart: (option: SleepOption) => void;
  onCancel: () => void;
}) {
  const options = SLEEP_OPTIONS.filter((o) => o.id !== 'chapter' || canUseChapter);
  const active = (id: SleepOption) =>
    timer != null && (id === 'chapter' ? timer.kind === 'chapter' : timer.kind === 'time' && timer.minutes === id);

  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-2">
          <Text style={{ color: theme.text }} className="text-sm font-semibold">
            Temporizador de sueño
          </Text>
          {timer?.kind === 'time' ? <SleepCountdown endsAt={timer.endsAt} color={theme.muted} /> : null}
          {timer?.kind === 'chapter' ? (
            <Text style={{ color: theme.muted }} className="text-xs">
              hasta el fin del capítulo
            </Text>
          ) : null}
        </View>
        {timer ? (
          <Pressable onPress={onCancel} hitSlop={8} accessibilityRole="button">
            <Text style={{ color: theme.accent }} className="text-sm">
              Desactivar
            </Text>
          </Pressable>
        ) : null}
      </View>
      <View className="flex-row flex-wrap gap-2">
        {options.map((o) => {
          const on = active(o.id);
          return (
            <Pressable
              key={String(o.id)}
              onPress={() => onStart(o.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={{
                borderColor: on ? theme.accent : theme.chromeBorder,
                backgroundColor: on ? theme.selection : 'transparent',
              }}
              className="rounded-full border px-3 py-1.5">
              <Text style={{ color: theme.text }} className="text-sm">
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Aviso al vencer el temporizador: oscurece la página poco a poco y deja que la pantalla
 * se apague sola (el lector deja de mantenerla encendida).
 */
export function SleepOverlay({
  visible,
  onContinue,
  onExtend,
}: {
  visible: boolean;
  onContinue: () => void;
  onExtend: () => void;
}) {
  const insets = useSafeAreaInsets();
  if (!visible) return null;
  return (
    <Animated.View
      entering={FadeIn.duration(1500).reduceMotion(ReduceMotion.System)}
      style={{ paddingBottom: insets.bottom + 32 }}
      className="absolute inset-0 items-center justify-end gap-6 bg-black/80 px-8"
      accessibilityViewIsModal>
      <View className="items-center gap-3">
        <Moon size={28} color="#D9D6D0" />
        <Text className="text-center text-lg font-semibold text-[#ECEAE6]">Se acabó el temporizador</Text>
        <Text className="text-center text-[15px] leading-[22px] text-[#B5B1AA]">
          Tu página está guardada. La pantalla se apagará sola cuando el móvil lo decida.
        </Text>
      </View>
      <View className="w-full gap-3">
        <Pressable
          onPress={onExtend}
          accessibilityRole="button"
          className="items-center rounded-2xl bg-[#ECEAE6] py-3.5 active:opacity-80">
          <Text className="text-base font-semibold text-[#1C1B1A]">Leer 15 minutos más</Text>
        </Pressable>
        <Pressable onPress={onContinue} accessibilityRole="button" className="items-center py-3 active:opacity-70">
          <Text className="text-base text-[#ECEAE6]">Seguir sin temporizador</Text>
        </Pressable>
      </View>
    </Animated.View>
  );
}
