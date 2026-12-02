import { asciiAt, type ByteSource, readU16BE, readU32BE, sniffImage } from './byte-source.ts';
import { type ParsedBookMetadata } from './types.ts';
import { utf8 } from './zip.ts';

/**
 * Metadatos de MOBI / AZW3 (contenedor PalmDB) sin leer el libro entero:
 *   - Cabecera PalmDB → tabla de offsets de registros
 *   - Registro 0 → cabecera PalmDOC + cabecera MOBI + bloque EXTH
 *   - EXTH 100 (autor), 503 (título), 524 (idioma), 103 (descripción), 201 (offset de portada)
 *
 * El texto del libro no se interpreta aquí (puede estar cifrado con DRM); solo metadatos.
 */

const EXTH_AUTHOR = 100;
const EXTH_DESCRIPTION = 103;
const EXTH_COVER_OFFSET = 201;
const EXTH_THUMB_OFFSET = 202;
const EXTH_TITLE = 503;
const EXTH_LANGUAGE = 524;
const NULL_INDEX = 0xffffffff;

export async function parseMobi(source: ByteSource): Promise<ParsedBookMetadata> {
  const pdb = await source.read(0, 78);
  const type = asciiAt(pdb, 60, 8);
  if (type !== 'BOOKMOBI' && type !== 'TEXtREAd') throw new Error(`PalmDB desconocido: ${type}`);

  const recordCount = readU16BE(pdb, 76);
  const table = await source.read(78, recordCount * 8);
  const offsets: number[] = [];
  for (let i = 0; i < recordCount; i++) offsets.push(readU32BE(table, i * 8));
  const recordEnd = (i: number) => (i + 1 < offsets.length ? offsets[i + 1] : source.size);

  const rec0 = await source.read(offsets[0], recordEnd(0) - offsets[0]);
  const palmName = asciiAt(pdb, 0, 32).replace(/\0.*$/, '').replace(/_/g, ' ').trim();

  if (asciiAt(rec0, 16, 4) !== 'MOBI') {
    // PalmDOC simple (TEXtREAd): solo tenemos el nombre de la base de datos.
    return { title: palmName || undefined };
  }

  const mobiHeaderLen = readU32BE(rec0, 20);
  const encoding = readU32BE(rec0, 28); // 65001 = UTF-8, 1252 = CP1252
  const decode = (b: Uint8Array) => (encoding === 65001 ? utf8(b) : cp1252(b));

  const fullNameOffset = readU32BE(rec0, 84);
  const fullNameLength = readU32BE(rec0, 88);
  const firstImageIndex = readU32BE(rec0, 108);
  const exthFlags = readU32BE(rec0, 128);

  let title =
    fullNameLength > 0 && fullNameOffset + fullNameLength <= rec0.length
      ? decode(rec0.subarray(fullNameOffset, fullNameOffset + fullNameLength)).trim()
      : '';
  const authors: string[] = [];
  let language: string | undefined;
  let description: string | undefined;
  let coverOffset: number | undefined;
  let thumbOffset: number | undefined;

  const exthStart = 16 + mobiHeaderLen;
  if (exthFlags & 0x40 && asciiAt(rec0, exthStart, 4) === 'EXTH') {
    const count = readU32BE(rec0, exthStart + 8);
    let p = exthStart + 12;
    for (let i = 0; i < count && p + 8 <= rec0.length; i++) {
      const recType = readU32BE(rec0, p);
      const recLen = readU32BE(rec0, p + 4);
      if (recLen < 8 || p + recLen > rec0.length) break;
      const data = rec0.subarray(p + 8, p + recLen);
      switch (recType) {
        case EXTH_AUTHOR:
          authors.push(decode(data).trim());
          break;
        case EXTH_TITLE:
          title = decode(data).trim() || title;
          break;
        case EXTH_LANGUAGE:
          language = decode(data).trim() || undefined;
          break;
        case EXTH_DESCRIPTION:
          description = decode(data).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || undefined;
          break;
        case EXTH_COVER_OFFSET:
          if (data.length >= 4) coverOffset = readU32BE(data, 0);
          break;
        case EXTH_THUMB_OFFSET:
          if (data.length >= 4) thumbOffset = readU32BE(data, 0);
          break;
      }
      p += recLen;
    }
  }

  let cover: ParsedBookMetadata['cover'];
  const imageOffset = coverOffset ?? thumbOffset;
  if (firstImageIndex !== NULL_INDEX && imageOffset !== undefined && imageOffset !== NULL_INDEX) {
    const idx = firstImageIndex + imageOffset;
    if (idx < offsets.length) {
      const bytes = await source.read(offsets[idx], recordEnd(idx) - offsets[idx]);
      const img = sniffImage(bytes);
      if (img) cover = { bytes, ...img };
    }
  }

  return {
    title: title || palmName || undefined,
    author: authors.filter(Boolean).join(', ') || undefined,
    language,
    description,
    cover,
  };
}

/** Windows-1252 → string. Los bytes 0x80–0x9F tienen caracteres propios (€, “, ”, …). */
const CP1252_HIGH: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020,
  0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152,
  0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022,
  0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a,
  0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
};

export function cp1252(b: Uint8Array): string {
  let s = '';
  for (const c of b) s += String.fromCharCode(CP1252_HIGH[c] ?? c);
  return s;
}
