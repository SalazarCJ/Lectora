import { inflateSync } from 'fflate';

import { type ByteSource, readU16LE, readU32LE } from './byte-source.ts';

/**
 * Lector ZIP mínimo con acceso aleatorio: lee el directorio central desde el final del
 * archivo y descomprime solo las entradas pedidas. Así un CBZ de 300 MB no se carga
 * entero en memoria para obtener la portada.
 *
 * Soporta los métodos 0 (stored) y 8 (deflate), que son los que usan EPUB y CBZ.
 */

export type ZipEntry = {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
};

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;
const ZIP64_LOCATOR_SIG = 0x07064b50;
const ZIP64_EOCD_SIG = 0x06064b50;
/** Límite defensivo para entradas que se descomprimen en memoria (portadas, OPF, XML). */
const MAX_ENTRY_BYTES = 40 * 1024 * 1024;

export class ZipError extends Error {}

export class ZipArchive {
  private readonly source: ByteSource;
  readonly entries: Map<string, ZipEntry>;

  private constructor(source: ByteSource, entries: Map<string, ZipEntry>) {
    this.source = source;
    this.entries = entries;
  }

  static async open(source: ByteSource): Promise<ZipArchive> {
    // EOCD: 22 bytes + comentario de hasta 65535 bytes al final del archivo.
    const tailLen = Math.min(source.size, 22 + 0xffff);
    const tail = await source.read(source.size - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (readU32LE(tail, i) === EOCD_SIG) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new ZipError('No es un archivo ZIP válido (sin EOCD)');

    let count = readU16LE(tail, eocd + 10);
    let cdSize = readU32LE(tail, eocd + 12);
    let cdOffset = readU32LE(tail, eocd + 16);

    // ZIP64: el localizador está justo antes del EOCD.
    if ((cdOffset === 0xffffffff || count === 0xffff) && eocd >= 20) {
      if (readU32LE(tail, eocd - 20) === ZIP64_LOCATOR_SIG) {
        const z64Offset = readU64LE(tail, eocd - 20 + 8);
        const z64 = await source.read(z64Offset, 56);
        if (readU32LE(z64, 0) !== ZIP64_EOCD_SIG) throw new ZipError('ZIP64 EOCD corrupto');
        count = readU64LE(z64, 32);
        cdSize = readU64LE(z64, 40);
        cdOffset = readU64LE(z64, 48);
      }
    }

    const cd = await source.read(cdOffset, cdSize);
    const entries = new Map<string, ZipEntry>();
    let p = 0;
    for (let i = 0; i < count && p + 46 <= cd.length; i++) {
      if (readU32LE(cd, p) !== CEN_SIG) throw new ZipError('Directorio central corrupto');
      const flags = readU16LE(cd, p + 8);
      const method = readU16LE(cd, p + 10);
      let compressedSize = readU32LE(cd, p + 20);
      let uncompressedSize = readU32LE(cd, p + 24);
      const nameLen = readU16LE(cd, p + 28);
      const extraLen = readU16LE(cd, p + 30);
      const commentLen = readU16LE(cd, p + 32);
      let localHeaderOffset = readU32LE(cd, p + 42);
      const nameBytes = cd.subarray(p + 46, p + 46 + nameLen);
      const name = decodeName(nameBytes, (flags & 0x800) !== 0);

      // Campo extra ZIP64 (id 0x0001) cuando algún tamaño u offset vale 0xFFFFFFFF.
      if (
        compressedSize === 0xffffffff ||
        uncompressedSize === 0xffffffff ||
        localHeaderOffset === 0xffffffff
      ) {
        let e = p + 46 + nameLen;
        const end = e + extraLen;
        while (e + 4 <= end) {
          const id = readU16LE(cd, e);
          const len = readU16LE(cd, e + 2);
          if (id === 0x0001) {
            let q = e + 4;
            if (uncompressedSize === 0xffffffff) {
              uncompressedSize = readU64LE(cd, q);
              q += 8;
            }
            if (compressedSize === 0xffffffff) {
              compressedSize = readU64LE(cd, q);
              q += 8;
            }
            if (localHeaderOffset === 0xffffffff) localHeaderOffset = readU64LE(cd, q);
            break;
          }
          e += 4 + len;
        }
      }

      if (!name.endsWith('/')) {
        entries.set(name, { name, method, compressedSize, uncompressedSize, localHeaderOffset });
      }
      p += 46 + nameLen + extraLen + commentLen;
    }
    return new ZipArchive(source, entries);
  }

  get names(): string[] {
    return [...this.entries.keys()];
  }

  /** Busca una entrada ignorando mayúsculas si no hay coincidencia exacta. */
  find(name: string): ZipEntry | undefined {
    const exact = this.entries.get(name);
    if (exact) return exact;
    const lower = name.toLowerCase();
    for (const e of this.entries.values()) if (e.name.toLowerCase() === lower) return e;
    return undefined;
  }

  async read(entryOrName: ZipEntry | string): Promise<Uint8Array> {
    const entry = typeof entryOrName === 'string' ? this.find(entryOrName) : entryOrName;
    if (!entry) throw new ZipError(`Entrada no encontrada: ${String(entryOrName)}`);
    if (entry.uncompressedSize > MAX_ENTRY_BYTES) {
      throw new ZipError(`Entrada demasiado grande: ${entry.name}`);
    }
    const loc = await this.source.read(entry.localHeaderOffset, 30);
    if (readU32LE(loc, 0) !== LOC_SIG) throw new ZipError('Cabecera local corrupta');
    const dataStart = entry.localHeaderOffset + 30 + readU16LE(loc, 26) + readU16LE(loc, 28);
    const raw = await this.source.read(dataStart, entry.compressedSize);

    if (entry.method === 0) return raw;
    if (entry.method === 8) {
      return inflateSync(raw, { out: new Uint8Array(entry.uncompressedSize) });
    }
    throw new ZipError(`Método de compresión no soportado (${entry.method}) en ${entry.name}`);
  }
}

function readU64LE(b: Uint8Array, o: number): number {
  // Suficiente hasta 2^53 (9 PB).
  return readU32LE(b, o) + readU32LE(b, o + 4) * 0x100000000;
}

function decodeName(bytes: Uint8Array, utf8Flag: boolean): string {
  let ascii = true;
  for (const c of bytes) if (c > 0x7f) ascii = false;
  if (ascii || utf8Flag) return utf8(bytes);
  // CP437 en ZIP antiguos: aproximamos con latin1 (solo afecta a nombres no ASCII).
  let s = '';
  for (const c of bytes) s += String.fromCharCode(c);
  return s;
}

export function utf8(bytes: Uint8Array): string {
  // Decodificador UTF-8 propio: no depende de TextDecoder (no siempre disponible en Hermes).
  let out = '';
  let i = 0;
  // Saltar BOM
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;
  const chunk: number[] = [];
  const flush = () => {
    out += String.fromCharCode.apply(null, chunk);
    chunk.length = 0;
  };
  while (i < bytes.length) {
    const c = bytes[i++];
    let cp: number;
    if (c < 0x80) cp = c;
    else if (c >= 0xc0 && c < 0xe0 && i < bytes.length) cp = ((c & 0x1f) << 6) | (bytes[i++] & 0x3f);
    else if (c >= 0xe0 && c < 0xf0 && i + 1 < bytes.length) {
      cp = ((c & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    } else if (c >= 0xf0 && i + 2 < bytes.length) {
      cp =
        ((c & 0x07) << 18) |
        ((bytes[i++] & 0x3f) << 12) |
        ((bytes[i++] & 0x3f) << 6) |
        (bytes[i++] & 0x3f);
    } else cp = 0xfffd;

    if (cp > 0xffff) {
      cp -= 0x10000;
      chunk.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else chunk.push(cp);
    if (chunk.length >= 8192) flush();
  }
  flush();
  return out;
}
