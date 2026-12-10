import { type ByteSource, readU16LE, readU32LE } from './byte-source.ts';
import { cp1252 } from './mobi.ts';
import { utf8 } from './zip.ts';

/**
 * Lector RAR mínimo (RAR 4 y RAR 5) con acceso aleatorio, para CBR.
 *
 * - Lista todas las entradas (nombres, tamaños, si están cifradas o partidas).
 * - Lee las entradas guardadas SIN compresión (método "store"), que es lo habitual en
 *   cómics: las imágenes ya vienen comprimidas y muchos programas las empaquetan tal cual.
 * - Las entradas comprimidas con el algoritmo RAR no se pueden leer: no hay un
 *   descompresor RAR en JS que funcione en Hermes (los que existen usan WebAssembly), y
 *   `read` lanza `RarUnsupportedError('compressed')` para que la UI lo explique.
 * Lógica pura (sin React Native), probada en Node.
 */

export type RarEntry = {
  name: string;
  dataOffset: number;
  packSize: number;
  unpackedSize: number;
  stored: boolean;
  encrypted: boolean;
  /** Parte de un RAR multivolumen (.part1.rar…): no se puede leer suelta. */
  split: boolean;
};

export type RarUnsupportedReason = 'compressed' | 'encrypted' | 'split' | 'encrypted-headers';

export class RarUnsupportedError extends Error {
  readonly reason: RarUnsupportedReason;
  constructor(reason: RarUnsupportedReason) {
    super(
      {
        compressed: 'Este RAR usa compresión RAR, que Lectora no puede descomprimir.',
        encrypted: 'Este RAR está protegido con contraseña.',
        'encrypted-headers': 'Este RAR está protegido con contraseña.',
        split: 'Este RAR está dividido en varios volúmenes.',
      }[reason],
    );
    this.reason = reason;
  }
}

export class RarError extends Error {}

const SIG4 = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00];
const SIG5 = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00];
/** Límite defensivo de entradas (y de iteraciones ante un archivo corrupto). */
const MAX_ENTRIES = 50_000;
/** Igual que en ZIP: lo que se lee entero a memoria (una página de cómic). */
const MAX_ENTRY_BYTES = 40 * 1024 * 1024;

/** 4 o 5 si los bytes empiezan por una firma RAR, null si no. */
export function rarVersion(head: Uint8Array): 4 | 5 | null {
  const starts = (sig: number[]) => sig.every((b, i) => head[i] === b);
  if (starts(SIG5)) return 5;
  if (starts(SIG4)) return 4;
  return null;
}

export class RarArchive {
  private readonly source: ByteSource;
  readonly entries: Map<string, RarEntry>;

  private constructor(source: ByteSource, entries: Map<string, RarEntry>) {
    this.source = source;
    this.entries = entries;
  }

  static async open(source: ByteSource): Promise<RarArchive> {
    const head = await source.read(0, 8);
    const version = rarVersion(head);
    if (!version) throw new RarError('No es un archivo RAR');
    const list = version === 5 ? await readRar5(source) : await readRar4(source);
    const entries = new Map<string, RarEntry>();
    for (const e of list) if (!entries.has(e.name)) entries.set(e.name, e);
    return new RarArchive(source, entries);
  }

  get names(): string[] {
    return [...this.entries.keys()];
  }

  /** ¿Se puede leer alguna entrada? (false = todo comprimido, cifrado o partido) */
  get readable(): boolean {
    for (const e of this.entries.values()) if (e.stored && !e.encrypted && !e.split) return true;
    return false;
  }

  async read(name: string): Promise<Uint8Array> {
    const entry = this.entries.get(name);
    if (!entry) throw new RarError(`Entrada no encontrada: ${name}`);
    if (entry.encrypted) throw new RarUnsupportedError('encrypted');
    if (entry.split) throw new RarUnsupportedError('split');
    if (!entry.stored) throw new RarUnsupportedError('compressed');
    if (entry.packSize > MAX_ENTRY_BYTES) throw new RarError(`Entrada demasiado grande: ${name}`);
    return this.source.read(entry.dataOffset, entry.packSize);
  }
}

// --- RAR 4 --------------------------------------------------------------------------

async function readRar4(source: ByteSource): Promise<RarEntry[]> {
  const out: RarEntry[] = [];
  let pos = SIG4.length;
  for (let guard = 0; guard < MAX_ENTRIES && pos + 7 <= source.size; guard++) {
    const base = await source.read(pos, 11);
    if (base.length < 7) break;
    const type = base[2];
    const flags = readU16LE(base, 3);
    const headSize = readU16LE(base, 5);
    if (headSize < 7) throw new RarError('Cabecera RAR corrupta');
    const addSize = flags & 0x8000 && base.length >= 11 ? readU32LE(base, 7) : 0;

    if (type === 0x73 && flags & 0x0080) throw new RarUnsupportedError('encrypted-headers');
    if (type === 0x7b) break; // fin del archivo

    if (type === 0x74) {
      const h = await source.read(pos, headSize);
      let packSize = readU32LE(h, 7);
      let unpackedSize = readU32LE(h, 11);
      const method = h[25];
      const nameSize = readU16LE(h, 26);
      let p = 32;
      if (flags & 0x0100) {
        packSize += readU32LE(h, 32) * 0x100000000;
        unpackedSize += readU32LE(h, 36) * 0x100000000;
        p = 40;
      }
      const nameBytes = h.subarray(p, p + nameSize);
      const isDir = (flags & 0x00e0) === 0x00e0;
      const name = decodeRar4Name(nameBytes, (flags & 0x0200) !== 0).replace(/\\/g, '/');
      if (!isDir && name) {
        out.push({
          name,
          dataOffset: pos + headSize,
          packSize,
          unpackedSize,
          stored: method === 0x30,
          encrypted: (flags & 0x0004) !== 0,
          split: (flags & 0x0003) !== 0,
        });
      }
      pos += headSize + packSize;
      continue;
    }

    pos += headSize + addSize;
  }
  return out;
}

/**
 * Nombre de archivo RAR 4. Con el flag Unicode, el campo lleva el nombre en la página de
 * códigos local, un 0 y el nombre Unicode codificado (algoritmo de unrar `DecodeFileName`).
 */
export function decodeRar4Name(bytes: Uint8Array, unicode: boolean): string {
  const zero = bytes.indexOf(0);
  if (!unicode || zero < 0) return isAscii(bytes) ? latin(bytes) : utf8OrCp1252(bytes);
  const name = bytes.subarray(0, zero);
  const enc = bytes.subarray(zero + 1);
  const out: number[] = [];
  let encPos = 0;
  let flags = 0;
  let flagBits = 0;
  const high = enc[encPos++] ?? 0;
  while (encPos < enc.length) {
    if (flagBits === 0) {
      flags = enc[encPos++];
      flagBits = 8;
    }
    switch (flags >> 6) {
      case 0:
        out.push(enc[encPos++]);
        break;
      case 1:
        out.push(enc[encPos++] + (high << 8));
        break;
      case 2:
        out.push(enc[encPos] + (enc[encPos + 1] << 8));
        encPos += 2;
        break;
      default: {
        let length = enc[encPos++];
        if (length & 0x80) {
          const correction = enc[encPos++];
          for (length = (length & 0x7f) + 2; length > 0 && out.length < name.length; length--) {
            out.push(((name[out.length] + correction) & 0xff) + (high << 8));
          }
        } else {
          for (length += 2; length > 0 && out.length < name.length; length--) out.push(name[out.length]);
        }
      }
    }
    flags = (flags << 2) & 0xff;
    flagBits -= 2;
  }
  return String.fromCharCode(...out);
}

function isAscii(b: Uint8Array) {
  return b.every((x) => x < 0x80);
}

function latin(b: Uint8Array) {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return s;
}

function utf8OrCp1252(b: Uint8Array) {
  const s = utf8(b);
  return s.includes('�') ? cp1252(b) : s;
}

// --- RAR 5 --------------------------------------------------------------------------

/** Entero de longitud variable de RAR 5: 7 bits por byte, el bit alto indica que sigue. */
export function readVint(b: Uint8Array, o: number): { value: number; next: number } {
  let value = 0;
  let mul = 1;
  for (let i = 0; i < 10 && o + i < b.length; i++) {
    const byte = b[o + i];
    value += (byte & 0x7f) * mul;
    mul *= 128;
    if (!(byte & 0x80)) return { value, next: o + i + 1 };
  }
  throw new RarError('Entero RAR5 truncado');
}

async function readRar5(source: ByteSource): Promise<RarEntry[]> {
  const out: RarEntry[] = [];
  let pos = SIG5.length;
  for (let guard = 0; guard < MAX_ENTRIES && pos + 7 <= source.size; guard++) {
    // CRC32 (4) + tamaño de cabecera (vint, ≤ 3 bytes en la práctica)
    const pre = await source.read(pos, 4 + 10);
    const sizeField = readVint(pre, 4);
    const headerSize = sizeField.value;
    const headerStart = sizeField.next; // relativo a `pos`
    if (headerSize <= 0 || headerSize > 2 * 1024 * 1024) throw new RarError('Cabecera RAR5 corrupta');
    const h = await source.read(pos + headerStart, headerSize);

    let p = 0;
    const type = readVint(h, p);
    p = type.next;
    const hflags = readVint(h, p);
    p = hflags.next;
    let extraSize = 0;
    let dataSize = 0;
    if (hflags.value & 0x0001) {
      const v = readVint(h, p);
      extraSize = v.value;
      p = v.next;
    }
    if (hflags.value & 0x0002) {
      const v = readVint(h, p);
      dataSize = v.value;
      p = v.next;
    }
    const dataOffset = pos + headerStart + headerSize;

    if (type.value === 4) throw new RarUnsupportedError('encrypted-headers');
    if (type.value === 5) break; // fin del archivo

    if (type.value === 2) {
      const fileFlags = readVint(h, p);
      p = fileFlags.next;
      const unpacked = readVint(h, p);
      p = unpacked.next;
      p = readVint(h, p).next; // atributos
      if (fileFlags.value & 0x0002) p += 4; // mtime
      if (fileFlags.value & 0x0004) p += 4; // CRC32 de los datos
      const compression = readVint(h, p);
      p = compression.next;
      p = readVint(h, p).next; // sistema operativo
      const nameLen = readVint(h, p);
      p = nameLen.next;
      const name = utf8(h.subarray(p, p + nameLen.value));
      const extra = extraSize ? h.subarray(headerSize - extraSize) : new Uint8Array(0);

      if (!(fileFlags.value & 0x0001) && name) {
        out.push({
          name,
          dataOffset,
          packSize: dataSize,
          unpackedSize: unpacked.value,
          stored: ((compression.value >> 7) & 0x7) === 0,
          encrypted: hasExtraRecord(extra, 0x01),
          split: (hflags.value & 0x0018) !== 0,
        });
      }
    }
    pos = dataOffset + dataSize;
  }
  return out;
}

function hasExtraRecord(extra: Uint8Array, recordType: number): boolean {
  let p = 0;
  while (p < extra.length) {
    const size = readVint(extra, p);
    const type = readVint(extra, size.next);
    if (type.value === recordType) return true;
    if (size.value <= 0) break;
    p = size.next + size.value;
  }
  return false;
}
