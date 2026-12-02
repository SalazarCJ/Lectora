/**
 * Paleta determinista para portadas tipográficas: el mismo título produce siempre los
 * mismos colores en cualquier dispositivo. Pares fondo/tinta con contraste ≥ 4.5:1.
 */
const PALETTES = [
  { background: '#1F3A5F', ink: '#F4EFE6', accent: '#E0B15A' }, // azul tinta
  { background: '#5B2333', ink: '#F7EDE2', accent: '#E8B4A0' }, // burdeos
  { background: '#2F4F3E', ink: '#F1F0E6', accent: '#C9D6A3' }, // verde bosque
  { background: '#EDE4D3', ink: '#2B2620', accent: '#A4492B' }, // pergamino
  { background: '#3D3A4B', ink: '#F2EEF7', accent: '#B8A9E0' }, // pizarra violeta
  { background: '#8C3B1E', ink: '#FBF1E6', accent: '#F2C28B' }, // terracota
  { background: '#E6EEF0', ink: '#1E2C33', accent: '#2C7A8C' }, // gris niebla
  { background: '#121212', ink: '#EDEAE4', accent: '#D4A65A' }, // negro
] as const;

export type CoverPalette = (typeof PALETTES)[number];

export function hashString(s: string): number {
  // FNV-1a 32 bits
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function paletteFor(title: string, author?: string | null): CoverPalette {
  return PALETTES[hashString(`${title}|${author ?? ''}`) % PALETTES.length];
}
