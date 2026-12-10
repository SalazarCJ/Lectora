/**
 * Limpieza de textos que vienen de los archivos (títulos, autores, nombres de carpeta) antes
 * de guardarlos o pintarlos.
 *
 * Los metadatos de PDF/MOBI/EPUB traen a menudo caracteres que ninguna fuente puede dibujar:
 * Android los pinta como un recuadro con una X ("tofu"). Los culpables habituales:
 * - Controles C0/C1 (U+0000–U+001F, U+007F–U+009F): bytes de PDFDocEncoding o Windows-1252
 *   mal decodificados como Latin-1.
 * - U+FFFD (carácter de reemplazo) y no-caracteres (U+FFFE, U+FFFF).
 * - Sustitutos UTF-16 sueltos (un emoji partido por la mitad al recortar bytes).
 * - Zona de uso privado (iconos de fuentes propietarias incrustadas en el PDF).
 * - Controles de formato invisibles: espacios de ancho cero, marcas bidi, BOM.
 * Lógica pura (sin React Native), probada en Node.
 */

// Controles C0 (salvo los espacios, que se tratan aparte), DEL y C1
const CONTROL = /[\u0000-\u0008\u000E-\u001F\u007F-\u009F]/g;
// Espacios "raros" que se convierten en un espacio normal
const SPACES = /[\t\n\v\f\r\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/g;
// Formato invisible: ZWSP, ZWNJ/ZWJ fuera de contexto, marcas LRM/RLM, embebidos bidi, BOM…
const INVISIBLE = /[\u00AD\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g;
// Uso privado (BMP) y no-caracteres / reemplazo
const PRIVATE_OR_INVALID = /[\uE000-\uF8FF\uFFF0-\uFFFF]/g;

/**
 * Devuelve el texto listo para mostrar: sin caracteres que salen como recuadro, con espacios
 * normalizados y en forma NFC (las tildes compuestas se ven igual en todas las fuentes).
 */
export function cleanDisplayText(input: string | null | undefined): string {
  if (!input) return '';
  let s = dropLoneSurrogatesAndSupplementaryPrivateUse(input);
  s = s.replace(SPACES, ' ').replace(CONTROL, '').replace(INVISIBLE, '').replace(PRIVATE_OR_INVALID, '');
  try {
    s = s.normalize('NFC');
  } catch {
    // Motores sin Intl completo: se deja como está
  }
  // Marcas combinantes al principio (sin letra base) también salen como recuadro
  s = s.replace(/^[\u0300-\u036F]+/, '');
  return s.replace(/ {2,}/g, ' ').trim();
}

/** Como `cleanDisplayText`, pero devuelve `fallback` si no queda nada legible. */
export function displayTextOr(input: string | null | undefined, fallback: string): string {
  return cleanDisplayText(input) || cleanDisplayText(fallback) || fallback;
}

function dropLoneSurrogatesAndSupplementaryPrivateUse(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        const cp = ((c - 0xd800) << 10) + (d - 0xdc00) + 0x10000;
        // Planos 15 y 16: uso privado suplementario
        if (cp < 0xf0000) out += s[i] + s[i + 1];
        i++;
      }
      continue; // sustituto alto sin pareja
    }
    if (c >= 0xdc00 && c <= 0xdfff) continue; // sustituto bajo suelto
    out += s[i];
  }
  return out;
}

/**
 * PDFDocEncoding (ISO 32000-1, anexo D): igual que Latin-1 salvo 0x18–0x1F y 0x80–0x9F,
 * donde van comillas tipográficas, guiones, viñetas, ligaduras… Leídos como Latin-1 eran
 * controles invisibles o recuadros.
 */
const PDF_DOC_HIGH: Record<number, number> = {
  0x18: 0x02d8, 0x19: 0x02c7, 0x1a: 0x02c6, 0x1b: 0x02d9, 0x1c: 0x02dd, 0x1d: 0x02db, 0x1e: 0x02da, 0x1f: 0x02dc,
  0x80: 0x2022, 0x81: 0x2020, 0x82: 0x2021, 0x83: 0x2026, 0x84: 0x2014, 0x85: 0x2013, 0x86: 0x0192, 0x87: 0x2044,
  0x88: 0x2039, 0x89: 0x203a, 0x8a: 0x2212, 0x8b: 0x2030, 0x8c: 0x201e, 0x8d: 0x201c, 0x8e: 0x201d, 0x8f: 0x2018,
  0x90: 0x2019, 0x91: 0x201a, 0x92: 0x2122, 0x93: 0xfb01, 0x94: 0xfb02, 0x95: 0x0141, 0x96: 0x0152, 0x97: 0x0160,
  0x98: 0x0178, 0x99: 0x017d, 0x9a: 0x0131, 0x9b: 0x0142, 0x9c: 0x0153, 0x9d: 0x0161, 0x9e: 0x017e, 0xa0: 0x20ac,
};

/** Decodifica una cadena de bytes (un char por byte) en PDFDocEncoding. */
export function pdfDocDecode(bytes: string): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes.charCodeAt(i) & 0xff;
    out += String.fromCharCode(PDF_DOC_HIGH[b] ?? b);
  }
  return out;
}
