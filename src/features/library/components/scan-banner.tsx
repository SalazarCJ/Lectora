import { X } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';

import { type ScanProgress } from '../services/library-scan.service.ts';

type Props = {
  progress: ScanProgress;
  scanning: boolean;
  onCancel: () => void;
  onRepick: () => void;
};

/** Progreso del escaneo y avisos (carpeta sin acceso, error). No ocupa espacio si no hay nada. */
export function ScanBanner({ progress, scanning, onCancel, onRepick }: Props) {
  if (progress.unavailableRoots.length && !scanning) {
    return (
      <Pressable onPress={onRepick} className="mx-5 rounded-xl bg-amber-100 p-3" accessibilityRole="button">
        <Text className="text-sm text-amber-900">
          Se perdió el acceso a «{progress.unavailableRoots.map((r) => r.label).join('», «')}». Toca para volver a
          elegir la carpeta.
        </Text>
      </Pressable>
    );
  }
  if (progress.phase === 'error') {
    return (
      <View className="mx-5 rounded-xl bg-red-100 p-3">
        <Text className="text-sm text-red-900">Error al escanear: {progress.error}</Text>
      </View>
    );
  }
  if (!scanning) return null;

  const label =
    progress.phase === 'scanning'
      ? `Buscando libros… ${progress.found}`
      : progress.phase === 'indexing'
        ? `Identificando ${progress.indexed} de ${progress.found}`
        : `Extrayendo portadas ${progress.extracted} de ${progress.toExtract}`;
  const ratio =
    progress.phase === 'indexing'
      ? progress.indexed / Math.max(1, progress.found)
      : progress.phase === 'extracting'
        ? progress.extracted / Math.max(1, progress.toExtract)
        : 0;

  return (
    <View className="mx-5 gap-2 rounded-xl bg-black/5 p-3 dark:bg-white/10" accessibilityLiveRegion="polite">
      <View className="flex-row items-center justify-between">
        <Text className="text-sm font-medium text-ink dark:text-ink-dark">{label}</Text>
        <Pressable onPress={onCancel} hitSlop={10} accessibilityLabel="Cancelar escaneo">
          <X size={16} color="#6B6862" />
        </Pressable>
      </View>
      <View className="h-1 overflow-hidden rounded-full bg-black/10">
        <View className="h-1 bg-accent" style={{ width: `${Math.round(ratio * 100)}%` }} />
      </View>
      {progress.currentFile ? (
        <Text numberOfLines={1} className="text-xs text-ink-muted">
          {progress.currentFile}
        </Text>
      ) : null}
    </View>
  );
}
