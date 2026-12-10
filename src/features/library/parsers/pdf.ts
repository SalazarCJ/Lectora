import { type ByteSource } from './byte-source.ts';
import { cleanDisplayText, pdfDocDecode } from './display-text.ts';
import { type ParsedBookMetadata } from './types.ts';
import { utf8 } from './zip.ts';

/**
 * Metadatos de PDF "best effort" leyendo solo el inicio y el final del archivo
 * (no se carga el PDF entero en memoria):
 *   - Nº de páginas: diccionario /Linearized (/N) o /Type /Pages (/Count) sin comprimir.
 *   - Título/autor: diccionario /Info sin comprimir.
 * Si el PDF usa object streams comprimidos no se encontrarán aquí; en ese caso el lector
 * (react-native-pdf) completa `total_pages` la primera vez que se abre el libro.
 * La portada la genera `CoverExtractorService` con react-native-pdf-thumbnail (nativo).
 */

export const PDF_PROBE_BYTES = 1024 * 1024;

export async function parsePdf(source: ByteSource): Promise<ParsedBookMetadata> {
  const headLen = Math.min(source.size, PDF_PROBE_BYTES);
  const head = latin1(await source.read(0, headLen));
  if (!head.startsWith('%PDF-')) throw new Error('No es un PDF válido');
  const tail =
    source.size > headLen
      ? latin1(await source.read(Math.max(headLen, source.size - PDF_PROBE_BYTES), PDF_PROBE_BYTES))
      : '';

  return { ...extractPdfInfo(head + '\n' + tail), cover: undefined };
}

export function extractPdfInfo(text: string): Pick<ParsedBookMetadata, 'title' | 'author' | 'pageCount'> {
  let pageCount: number | undefined;

  const linearized = /\/Linearized\s+[\d.]+[^>]*?\/N\s+(\d+)/.exec(text.slice(0, 2048));
  if (linearized) pageCount = Number(linearized[1]);

  if (!pageCount) {
    // El /Pages raíz es el que tiene el mayor /Count. Para cada "/Type /Pages" miramos
    // el diccionario que lo contiene (entre el "<<" anterior y el ">>" siguiente).
    let max = 0;
    const typeRe = /\/Type\s*\/Pages\b/g;
    for (let m = typeRe.exec(text); m; m = typeRe.exec(text)) {
      const start = text.lastIndexOf('<<', m.index);
      const end = text.indexOf('>>', m.index);
      if (start < 0 || end < 0 || m.index - start > 2000 || end - m.index > 2000) continue;
      const count = /\/Count\s+(\d+)/.exec(text.slice(start, end));
      if (count) max = Math.max(max, Number(count[1]));
    }
    if (max > 0) pageCount = max;
  }

  const title = cleanTitle(readInfoString(text, 'Title'));
  const author = cleanDisplayText(readInfoString(text, 'Author'));

  return { title, author: author || undefined, pageCount };
}

/** Lee /Key (literal) o /Key <hex> del último diccionario /Info que lo contenga. */
function readInfoString(text: string, key: string): string | undefined {
  const re = new RegExp(`/${key}\\s*(\\((?:\\\\.|[^\\\\)])*\\)|<[0-9A-Fa-f\\s]*>)`, 'g');
  let last: string | undefined;
  for (let m = re.exec(text); m; m = re.exec(text)) last = m[1];
  if (!last) return undefined;
  const value = last.startsWith('(') ? decodeLiteral(last.slice(1, -1)) : decodeHex(last.slice(1, -1));
  return value.replace(/\0/g, '').trim() || undefined;
}

function decodeLiteral(s: string): string {
  let bytes = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== '\\') {
      bytes += c;
      continue;
    }
    const n = s[++i];
    if (n === undefined) break;
    if (/[0-7]/.test(n)) {
      let oct = n;
      while (oct.length < 3 && /[0-7]/.test(s[i + 1] ?? '')) oct += s[++i];
      bytes += String.fromCharCode(parseInt(oct, 8));
    } else if (n === 'n') bytes += '\n';
    else if (n === 'r') bytes += '\r';
    else if (n === 't') bytes += '\t';
    else if (n === 'b') bytes += '\b';
    else if (n === 'f') bytes += '\f';
    else if (n === '\r' || n === '\n') {
      if (n === '\r' && s[i + 1] === '\n') i++;
    } else bytes += n;
  }
  return decodeTextString(bytes);
}

function decodeHex(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  let bytes = '';
  for (let i = 0; i < clean.length; i += 2) bytes += String.fromCharCode(parseInt(clean.substr(i, 2).padEnd(2, '0'), 16));
  return decodeTextString(bytes);
}

/** "Text string" de PDF: UTF-16BE con BOM, UTF-8 con BOM (PDF 2.0) o PDFDocEncoding (~latin1). */
function decodeTextString(bytes: string): string {
  if (bytes.charCodeAt(0) === 0xfe && bytes.charCodeAt(1) === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes.charCodeAt(i) << 8) | bytes.charCodeAt(i + 1));
    }
    return out;
  }
  if (bytes.startsWith('\xef\xbb\xbf')) {
    const raw = bytes.slice(3);
    const arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i) & 0xff;
    return utf8(arr);
  }
  return pdfDocDecode(bytes);
}

/** Descarta títulos basura típicos que ponen los programas de maquetación. */
function cleanTitle(title: string | undefined): string | undefined {
  if (!title) return undefined;
  const t = cleanDisplayText(title);
  if (t.length < 2) return undefined;
  if (/^(untitled|sin t[ií]tulo|microsoft word\b|document\d*$)/i.test(t)) return undefined;
  if (/\.(docx?|pdf|indd|odt|rtf|tex|qxd|pages)$/i.test(t)) return undefined;
  return t;
}

function latin1(b: Uint8Array): string {
  let s = '';
  const CHUNK = 8192;
  for (let i = 0; i < b.length; i += CHUNK) {
    s += String.fromCharCode.apply(null, Array.from(b.subarray(i, i + CHUNK)));
  }
  return s;
}
