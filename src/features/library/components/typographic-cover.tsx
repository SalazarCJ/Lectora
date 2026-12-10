import { Text, View } from 'react-native';

import { type BookFormat, formatLabel } from '../parsers/formats.ts';
import { paletteFor } from '../parsers/generated-cover.ts';

type Props = {
  title: string;
  author?: string | null;
  format: BookFormat;
  /** Ancho en px; la altura sigue la proporción 2:3 de una portada. */
  width: number;
};

/**
 * Portada de respaldo para libros sin imagen: título, autor y formato sobre un color
 * derivado del título (el mismo en todos los dispositivos). Escala con `width`.
 */
export function TypographicCover({ title, author, format, width }: Props) {
  const palette = paletteFor(title, author);
  const s = width / 120; // diseño de referencia a 120 px de ancho

  return (
    <View
      style={{ width, height: width * 1.5, backgroundColor: palette.background, padding: 10 * s }}
      className="justify-between overflow-hidden rounded-md">
      <View style={{ height: 2 * s, width: 24 * s, backgroundColor: palette.accent }} />

      <Text
        numberOfLines={5}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        style={{ color: palette.ink, fontSize: 15 * s, lineHeight: 18 * s, fontFamily: 'serif' }}
        className="font-semibold">
        {title}
      </Text>

      <View className="gap-1">
        {author ? (
          <Text numberOfLines={2} style={{ color: palette.ink, fontSize: 9 * s, opacity: 0.85 }}>
            {author}
          </Text>
        ) : null}
        <Text
          style={{ color: palette.accent, fontSize: 8 * s, letterSpacing: 1.5 * s }}
          className="font-bold uppercase">
          {formatLabel(format)}
        </Text>
      </View>
    </View>
  );
}
