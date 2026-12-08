export type ReaderThemeId = 'light' | 'sepia' | 'dark' | 'oled';

export type ReaderTheme = {
  id: ReaderThemeId;
  label: string;
  background: string;
  text: string;
  muted: string;
  accent: string;
  /** Fondo de las barras del menú flotante. */
  chrome: string;
  chromeBorder: string;
  statusBar: 'light' | 'dark';
  /** Selección de texto dentro del libro. */
  selection: string;
};

export const READER_THEMES: Record<ReaderThemeId, ReaderTheme> = {
  light: {
    id: 'light',
    label: 'Claro',
    background: '#FFFFFF',
    text: '#1C1B1A',
    muted: '#6B6862',
    accent: '#B4532A',
    chrome: 'rgba(250,247,242,0.97)',
    chromeBorder: 'rgba(0,0,0,0.08)',
    statusBar: 'dark',
    selection: 'rgba(180,83,42,0.25)',
  },
  sepia: {
    id: 'sepia',
    label: 'Sepia',
    background: '#F4ECD8',
    text: '#5B4636',
    muted: '#8A7660',
    accent: '#9C4A22',
    chrome: 'rgba(236,225,200,0.97)',
    chromeBorder: 'rgba(91,70,54,0.15)',
    statusBar: 'dark',
    selection: 'rgba(156,74,34,0.25)',
  },
  dark: {
    id: 'dark',
    label: 'Oscuro',
    background: '#1E1E1E',
    text: '#D9D6D0',
    muted: '#9C978F',
    accent: '#E08A5E',
    chrome: 'rgba(40,40,40,0.97)',
    chromeBorder: 'rgba(255,255,255,0.08)',
    statusBar: 'light',
    selection: 'rgba(224,138,94,0.35)',
  },
  oled: {
    id: 'oled',
    label: 'OLED',
    background: '#000000',
    text: '#BDBAB4',
    muted: '#7C7872',
    accent: '#E08A5E',
    chrome: 'rgba(12,12,12,0.97)',
    chromeBorder: 'rgba(255,255,255,0.1)',
    statusBar: 'light',
    selection: 'rgba(224,138,94,0.35)',
  },
};

export const READER_THEME_ORDER: ReaderThemeId[] = ['light', 'sepia', 'dark', 'oled'];

/**
 * Tema para epub.js (CSS inyectado en el iframe del libro). `!important` porque muchos
 * EPUB fijan sus propios colores; se fuerzan fondo y texto pero no tamaños ni fuentes.
 */
export function epubThemeFor(t: ReaderTheme) {
  const textColor = `${t.text} !important`;
  return {
    body: { background: `${t.background} !important`, color: textColor },
    'p, span, li, div, h1, h2, h3, h4, h5, h6, blockquote, td, th, em, strong, i, b': { color: textColor },
    a: { color: `${t.accent} !important`, 'pointer-events': 'auto', cursor: 'pointer' },
    '::selection': { background: t.selection },
    // Imágenes con fondo blanco: en temas oscuros se atenúan un poco
    img: { opacity: t.id === 'dark' || t.id === 'oled' ? '0.88' : '1' },
  };
}

export type EpubTypography = {
  fontSize: number;
  lineHeight: number;
  fontFamily: 'original' | 'serif' | 'sans' | 'dyslexic';
};

const FAMILY_CSS: Record<EpubTypography['fontFamily'], string | null> = {
  original: null,
  serif: "Georgia, 'Noto Serif', 'Times New Roman', serif",
  sans: "-apple-system, 'Roboto', 'Helvetica Neue', Arial, sans-serif",
  dyslexic: "'OpenDyslexic', sans-serif",
};

/**
 * CSS de tipografía que se inyecta en cada capítulo del EPUB. Tamaño e interlineado se
 * fuerzan; la familia solo si el usuario no eligió "Original" (respetar la del libro).
 * `fontFaceCss` lleva el @font-face de OpenDyslexic cuando hace falta.
 */
export function epubTypographyCss(t: EpubTypography, fontFaceCss = ''): string {
  const family = FAMILY_CSS[t.fontFamily];
  return [
    t.fontFamily === 'dyslexic' ? fontFaceCss : '',
    `html { font-size: ${t.fontSize}% !important; }`,
    `body { line-height: ${t.lineHeight} !important; ${family ? `font-family: ${family} !important;` : ''} }`,
    `p, li, blockquote, dd, div { line-height: ${t.lineHeight} !important; }`,
    family ? `p, li, span, div, blockquote, h1, h2, h3, h4, h5, h6, a, em, i, b, strong { font-family: ${family} !important; }` : '',
    // Que nada se salga del ancho de la pantalla (palabras largas, URLs, código, tablas)
    'body { overflow-wrap: break-word; word-wrap: break-word; }',
    'pre { white-space: pre-wrap !important; }',
    'table, img, svg, video { max-width: 100% !important; }',
  ].join('\n');
}

/** Colores de subrayado (semitransparentes para que el texto siga legible). */
export const HIGHLIGHT_FILL: Record<'yellow' | 'green' | 'blue' | 'pink', string> = {
  yellow: '#F5D547',
  green: '#7BD389',
  blue: '#6EB5FF',
  pink: '#F48FB1',
};
