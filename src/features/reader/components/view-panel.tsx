import { LayoutGrid, RotateCw } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';

import { isOrientationLockAvailable } from '../hooks/use-orientation-lock.ts';
import {
  type ComicView,
  MARGIN_TRIMS,
  nextRotation,
  PAGE_FITS,
  PAGE_LAYOUTS,
  READING_DIRECTIONS,
} from '../services/comic-layout.ts';
import { ORIENTATION_LOCKS, type OrientationLockPref } from '../store/reader-prefs.ts';
import { type ReaderTheme } from '../theme/reader-themes.ts';

type Props = {
  theme: ReaderTheme;
  /** comic = todas las opciones; pdf = desplazamiento y sentido; null = solo orientación. */
  mode: 'comic' | 'pdf' | null;
  view: ComicView;
  onChangeView: (patch: Partial<ComicView>) => void;
  orientation: OrientationLockPref;
  onChangeOrientation: (o: OrientationLockPref) => void;
  onOpenOverview?: () => void;
};

const PDF_SCROLL: { id: 'single' | 'vertical'; label: string }[] = [
  { id: 'single', label: 'Por páginas' },
  { id: 'vertical', label: 'Continuo vertical' },
];

/**
 * Panel "Vista" del lector: cómo se colocan las páginas (1 o 2, vertical), sentido de
 * lectura, ajuste, recorte de márgenes, rotación de la página y bloqueo de orientación.
 */
export function ViewPanel({ theme, mode, view, onChangeView, orientation, onChangeOrientation, onOpenOverview }: Props) {
  const lockAvailable = isOrientationLockAvailable();
  const paged = view.layout !== 'vertical';

  return (
    <View className="gap-3.5">
      {mode === 'comic' ? (
        <>
          <Segmented
            theme={theme}
            label="Páginas"
            options={PAGE_LAYOUTS}
            value={view.layout}
            onChange={(layout) => onChangeView({ layout })}
          />
          {paged ? (
            <Segmented
              theme={theme}
              label="Sentido de lectura"
              options={READING_DIRECTIONS}
              value={view.direction}
              onChange={(direction) => onChangeView({ direction })}
            />
          ) : null}
          {view.layout === 'single' ? (
            <Segmented
              theme={theme}
              label="Ajuste"
              options={PAGE_FITS}
              value={view.fit}
              onChange={(fit) => onChangeView({ fit })}
            />
          ) : null}
          <Segmented
            theme={theme}
            label="Recortar márgenes blancos"
            options={MARGIN_TRIMS}
            value={view.trim}
            onChange={(trim) => onChangeView({ trim })}
          />
          <View className="flex-row gap-2">
            <ActionButton
              theme={theme}
              label={view.rotation ? `Rotar página · ${view.rotation}°` : 'Rotar página'}
              hint="Gira la página 90 grados en el sentido de las agujas del reloj"
              icon={<RotateCw size={17} color={view.rotation ? theme.accent : theme.text} />}
              onPress={() => onChangeView({ rotation: nextRotation(view.rotation) })}
            />
            {onOpenOverview ? (
              <ActionButton
                theme={theme}
                label="Vista rápida"
                hint="Muestra todas las páginas en miniatura para saltar a una"
                icon={<LayoutGrid size={17} color={theme.text} />}
                onPress={onOpenOverview}
              />
            ) : null}
          </View>
        </>
      ) : null}

      {mode === 'pdf' ? (
        <>
          <Segmented
            theme={theme}
            label="Desplazamiento"
            options={PDF_SCROLL}
            value={view.layout === 'vertical' ? 'vertical' : 'single'}
            onChange={(layout) => onChangeView({ layout })}
          />
          {paged ? (
            <Segmented
              theme={theme}
              label="Sentido de lectura"
              options={READING_DIRECTIONS}
              value={view.direction}
              onChange={(direction) => onChangeView({ direction })}
            />
          ) : null}
        </>
      ) : null}

      {lockAvailable ? (
        <Segmented
          theme={theme}
          label="Orientación de la pantalla"
          options={ORIENTATION_LOCKS}
          value={orientation}
          onChange={onChangeOrientation}
        />
      ) : (
        <Text style={{ color: theme.muted }} className="text-xs">
          Bloquear la orientación estará disponible al instalar la nueva versión de la app.
        </Text>
      )}
    </View>
  );
}

function Segmented<T extends string | number>({
  theme,
  label,
  options,
  value,
  onChange,
}: {
  theme: ReaderTheme;
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View className="gap-1.5">
      <Text style={{ color: theme.muted }} className="text-xs">
        {label}
      </Text>
      <View className="flex-row gap-1.5" accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((o) => {
          const active = o.id === value;
          return (
            <Pressable
              key={String(o.id)}
              onPress={() => onChange(o.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              style={{
                borderColor: active ? theme.accent : theme.chromeBorder,
                backgroundColor: active ? theme.selection : 'transparent',
              }}
              className="flex-1 items-center rounded-full border px-1 py-1.5">
              <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: theme.text }} className="text-[13px]">
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function ActionButton({
  theme,
  label,
  hint,
  icon,
  onPress,
}: {
  theme: ReaderTheme;
  label: string;
  hint: string;
  icon: React.ReactNode;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityHint={hint}
      style={{ borderColor: theme.chromeBorder }}
      className="flex-1 flex-row items-center justify-center gap-2 rounded-full border py-2 active:opacity-70">
      {icon}
      <Text numberOfLines={1} style={{ color: theme.text }} className="text-[13px]">
        {label}
      </Text>
    </Pressable>
  );
}
