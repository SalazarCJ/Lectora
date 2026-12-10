/**
 * Acceso aleatorio de solo lectura a un archivo. Los parsers dependen solo de esta interfaz,
 * así funcionan igual con `expo-file-system` (app) y con `node:fs` (tests).
 */
export interface ByteSource {
  readonly size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

/** ByteSource sobre un buffer ya cargado en memoria. */
export function bufferSource(data: Uint8Array): ByteSource {
  return {
    size: data.byteLength,
    read: async (offset, length) => data.subarray(offset, Math.min(offset + length, data.byteLength)),
  };
}

export function readU16LE(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}

export function readU32LE(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

export function readU16BE(b: Uint8Array, o: number): number {
  return (b[o] << 8) | b[o + 1];
}

export function readU32BE(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

export function asciiAt(b: Uint8Array, o: number, len: number): string {
  let s = '';
  for (let i = o; i < o + len && i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
}

export type ImageType = { mediaType: string; ext: 'jpg' | 'png' | 'gif' | 'webp' | 'bmp' | 'tiff' | 'avif' | 'heic' };

/** Detecta el tipo de imagen por sus bytes mágicos. */
export function sniffImage(b: Uint8Array): ImageType | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mediaType: 'image/jpeg', ext: 'jpg' };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return { mediaType: 'image/png', ext: 'png' };
  if (asciiAt(b, 0, 4) === 'GIF8') return { mediaType: 'image/gif', ext: 'gif' };
  if (asciiAt(b, 0, 4) === 'RIFF' && asciiAt(b, 8, 4) === 'WEBP')
    return { mediaType: 'image/webp', ext: 'webp' };
  if (b[0] === 0x42 && b[1] === 0x4d) return { mediaType: 'image/bmp', ext: 'bmp' };
  if (asciiAt(b, 0, 4) === 'II*\0' || asciiAt(b, 0, 4) === 'MM\0*') return { mediaType: 'image/tiff', ext: 'tiff' };
  if (asciiAt(b, 4, 4) === 'ftyp') {
    const brand = asciiAt(b, 8, 4);
    if (brand === 'avif' || brand === 'avis') return { mediaType: 'image/avif', ext: 'avif' };
    if (brand === 'heic' || brand === 'heix' || brand === 'mif1') return { mediaType: 'image/heic', ext: 'heic' };
  }
  return null;
}
