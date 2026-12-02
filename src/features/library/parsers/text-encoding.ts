import { cp1252 } from './mobi.ts';
import { utf8 } from './zip.ts';

/** ¿Es UTF-8 válido? (sin secuencias truncadas ni bytes de continuación sueltos) */
export function isValidUtf8(b: Uint8Array): boolean {
  let i = 0;
  while (i < b.length) {
    const c = b[i];
    const n = c < 0x80 ? 0 : c >= 0xc2 && c < 0xe0 ? 1 : c >= 0xe0 && c < 0xf0 ? 2 : c >= 0xf0 && c < 0xf5 ? 3 : -1;
    if (n < 0) return false;
    if (i + n >= b.length && n > 0) return false;
    for (let k = 1; k <= n; k++) if ((b[i + k] & 0xc0) !== 0x80) return false;
    i += n + 1;
  }
  return true;
}

/**
 * Decodifica un TXT: UTF-16 (con BOM), UTF-8 o, si no es UTF-8 válido, Windows-1252
 * (lo habitual en TXT antiguos en español). Normaliza los saltos de línea a \n.
 */
export function decodeText(b: Uint8Array): string {
  let text: string;
  if (b[0] === 0xff && b[1] === 0xfe) text = utf16(b.subarray(2), true);
  else if (b[0] === 0xfe && b[1] === 0xff) text = utf16(b.subarray(2), false);
  else if (isValidUtf8(b)) text = utf8(b);
  else text = cp1252(b);
  return text.replace(/\r\n?/g, '\n');
}

function utf16(b: Uint8Array, le: boolean): string {
  let s = '';
  for (let i = 0; i + 1 < b.length; i += 2) {
    s += String.fromCharCode(le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1]);
  }
  return s;
}
