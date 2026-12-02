import { Host, Slider } from '@expo/ui';
import { Check, Minus, Plus, Sun, SunDim } from 'lucide-react-native';
import { type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FONT_FAMILIES, TYPOGRAPHY_LIMITS, type Typography } from '../store/reader-prefs.ts';
import { READER_THEME_ORDER, READER_THEMES, type ReaderTheme, type ReaderThemeId } from '../theme/reader-themes.ts';

type Props = {
  theme: ReaderTheme;
  onChangeTheme: (id: ReaderThemeId) => void;
  typography: Typography;
  onChangeTypography: (patch: Partial<Typography>) => void;
  /** null = sin controles de tipografía (PDF/CBZ). */
  typographyMode: 'epub' | 'txt' | null;
  brightness: number | null;
  onChangeBrightness: (v: number | null) => void;
};

/** Panel "Aa": tema, brillo y tipografía. */
export function AppearancePanel({
  theme,
  onChangeTheme,
  typography,
  onChangeTypography,
  typographyMode,
  brightness,
  onChangeBrightness,
}: Props) {
  const L = TYPOGRAPHY_LIMITS;
  return (
    <View className="gap-4">
      {/* Temas */}
      <View className="flex-row gap-2.5">
        {READER_THEME_ORDER.map((id) => {
          const t = READER_THEMES[id];
          const active = id === theme.id;
          return (
            <Pressable
              key={id}
              onPress={() => onChangeTheme(id)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`Tema ${t.label}`}
              style={{ backgroundColor: t.background, borderColor: active ? theme.accent : theme.chromeBorder }}
              className="flex-1 items-center gap-0.5 rounded-xl border-2 py-2.5">
              <Text style={{ color: t.text }} className="font-serif text-lg">
                Aa
              </Text>
              <View className="flex-row items-center gap-1">
                {active ? <Check size={11} color={t.text} /> : null}
                <Text style={{ color: t.text }} className="text-[11px]">
                  {t.label}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      {/* Brillo */}
      <View className="flex-row items-center gap-3">
        <SunDim size={18} color={theme.muted} />
        <Host matchContents={{ vertical: true }} style={{ flex: 1 }}>
          <Slider
            value={brightness ?? 0.5}
            min={0.05}
            max={1}
            onValueChange={(v) => onChangeBrightness(v)}
          />
        </Host>
        <Sun size={20} color={theme.muted} />
        <Pressable
          onPress={() => onChangeBrightness(null)}
          accessibilityRole="button"
          accessibilityLabel="Usar el brillo del sistema"
          accessibilityState={{ selected: brightness == null }}
          style={{ borderColor: brightness == null ? theme.accent : theme.chromeBorder }}
          className="rounded-full border px-2.5 py-1">
          <Text style={{ color: brightness == null ? theme.accent : theme.muted }} className="text-xs">
            Auto
          </Text>
        </Pressable>
      </View>

      {typographyMode ? (
        <>
          <View className="flex-row gap-2">
            <Stepper
              theme={theme}
              label="Tamaño"
              value={`${typography.fontSize}%`}
              onMinus={() => onChangeTypography({ fontSize: typography.fontSize - L.fontSize.step })}
              onPlus={() => onChangeTypography({ fontSize: typography.fontSize + L.fontSize.step })}
              minusIcon={<Text style={{ color: theme.text }} className="text-sm">A</Text>}
              plusIcon={<Text style={{ color: theme.text }} className="text-xl">A</Text>}
            />
            <Stepper
              theme={theme}
              label="Interlineado"
              value={typography.lineHeight.toFixed(1)}
              onMinus={() => onChangeTypography({ lineHeight: typography.lineHeight - L.lineHeight.step })}
              onPlus={() => onChangeTypography({ lineHeight: typography.lineHeight + L.lineHeight.step })}
            />
            <Stepper
              theme={theme}
              label="Márgenes"
              value={`${typography.margin}`}
              onMinus={() => onChangeTypography({ margin: typography.margin - L.margin.step })}
              onPlus={() => onChangeTypography({ margin: typography.margin + L.margin.step })}
            />
          </View>

          <View className="flex-row flex-wrap gap-2">
            {FONT_FAMILIES.filter((f) => typographyMode === 'epub' || f.id !== 'dyslexic').map((f) => {
              const active = f.id === typography.fontFamily;
              return (
                <Pressable
                  key={f.id}
                  onPress={() => onChangeTypography({ fontFamily: f.id })}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  style={{
                    borderColor: active ? theme.accent : theme.chromeBorder,
                    backgroundColor: active ? theme.selection : 'transparent',
                  }}
                  className="rounded-full border px-3 py-1.5">
                  <Text
                    style={{
                      color: theme.text,
                      fontFamily: f.id === 'serif' ? 'serif' : f.id === 'sans' ? undefined : undefined,
                    }}
                    className="text-sm">
                    {f.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
    </View>
  );
}

function Stepper({
  theme,
  label,
  value,
  onMinus,
  onPlus,
  minusIcon,
  plusIcon,
}: {
  theme: ReaderTheme;
  label: string;
  value: string;
  onMinus: () => void;
  onPlus: () => void;
  minusIcon?: ReactNode;
  plusIcon?: ReactNode;
}) {
  return (
    <View style={{ borderColor: theme.chromeBorder }} className="flex-1 items-center gap-1 rounded-xl border py-1.5">
      <Text style={{ color: theme.muted }} className="text-[11px]">
        {label} · {value}
      </Text>
      <View className="flex-row items-center gap-5">
        <Pressable onPress={onMinus} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Reducir ${label}`}>
          {minusIcon ?? <Minus size={18} color={theme.text} />}
        </Pressable>
        <Pressable onPress={onPlus} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Aumentar ${label}`}>
          {plusIcon ?? <Plus size={18} color={theme.text} />}
        </Pressable>
      </View>
    </View>
  );
}
