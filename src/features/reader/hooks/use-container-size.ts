import { useCallback, useState } from 'react';
import { type LayoutChangeEvent } from 'react-native';

export type Size = { width: number; height: number };

/**
 * Tamaño real del contenedor del lector, medido con onLayout.
 *
 * `useWindowDimensions` no sirve para esto: en Android, según el modo edge-to-edge y la
 * barra de navegación, la altura de la ventana no coincide con el área visible, y la
 * página queda cortada o con un hueco. Se mide el área que de verdad ocupa el lector
 * (y se vuelve a medir al girar el dispositivo o cambiar el tamaño de la ventana).
 */
export function useContainerSize() {
  const [size, setSize] = useState<Size | null>(null);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const width = Math.floor(e.nativeEvent.layout.width);
    const height = Math.floor(e.nativeEvent.layout.height);
    if (width <= 0 || height <= 0) return;
    setSize((prev) => (prev && prev.width === width && prev.height === height ? prev : { width, height }));
  }, []);
  return { size, onLayout };
}
