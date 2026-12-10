import { CryptoDigestAlgorithm, digest, digestStringAsync } from 'expo-crypto';
import { type File, type FileHandle, FileMode } from 'expo-file-system';

import { type ByteSource } from '../parsers/byte-source.ts';

export type OpenedSource = { source: ByteSource; close: () => Promise<void> };

/**
 * Abre un archivo (file:// o content:// de SAF) con acceso aleatorio de solo lectura.
 * Si la plataforma no permite abrir un handle, se cae a leer el archivo entero en memoria.
 * Hay que llamar a `close()` al terminar.
 */
export async function openFileSource(file: File): Promise<OpenedSource> {
  let handle: FileHandle | null = null;
  try {
    handle = file.open(FileMode.ReadOnly);
  } catch {
    handle = null;
  }

  if (!handle) {
    const all = await file.bytes();
    return {
      source: {
        size: all.byteLength,
        read: async (offset, length) => all.subarray(offset, Math.min(offset + length, all.byteLength)),
      },
      close: async () => {},
    };
  }

  const size = handle.size ?? file.size;
  const h = handle;
  let closed = false;
  // Lecturas serializadas: el handle tiene un único cursor.
  let queue: Promise<unknown> = Promise.resolve();
  const source: ByteSource = {
    size,
    read(offset, length) {
      const len = Math.max(0, Math.min(length, size - offset));
      const job = queue.then(async () => {
        if (closed) throw new Error('Archivo cerrado');
        if (len === 0) return new Uint8Array(0);
        h.offset = offset;
        return h.readBytes(len);
      });
      queue = job.catch(() => undefined);
      return job;
    },
  };

  return {
    source,
    close: async () => {
      if (closed) return;
      await queue.catch(() => undefined);
      closed = true;
      h.close();
    },
  };
}

/** Abre el archivo, ejecuta `fn` y lo cierra siempre. */
export async function withFileSource<T>(file: File, fn: (source: ByteSource) => Promise<T>): Promise<T> {
  const { source, close } = await openFileSource(file);
  try {
    return await fn(source);
  } finally {
    await close();
  }
}

const FINGERPRINT_SLICE = 64 * 1024;

/**
 * Huella estable del contenido, igual en todos los dispositivos:
 *   v1:<sha256(tamaño ‖ primeros 64 KB ‖ últimos 64 KB)>
 * Leer solo 128 KB la hace instantánea incluso con PDFs de cientos de MB.
 */
export async function fingerprintSource(source: ByteSource): Promise<string> {
  const head = await source.read(0, FINGERPRINT_SLICE);
  const tail =
    source.size > FINGERPRINT_SLICE * 2
      ? await source.read(source.size - FINGERPRINT_SLICE, FINGERPRINT_SLICE)
      : source.size > FINGERPRINT_SLICE
        ? await source.read(FINGERPRINT_SLICE, source.size - FINGERPRINT_SLICE)
        : new Uint8Array(0);

  const sizeBytes = new TextEncoderLite().encode(String(source.size) + '|');
  const buf = new Uint8Array(sizeBytes.length + head.length + tail.length);
  buf.set(sizeBytes, 0);
  buf.set(head, sizeBytes.length);
  buf.set(tail, sizeBytes.length + head.length);

  const hash = await digest(CryptoDigestAlgorithm.SHA256, buf);
  return `v1:${toHex(new Uint8Array(hash))}`;
}

function toHex(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return s;
}

/** Solo necesitamos codificar dígitos ASCII; evita depender de TextEncoder. */
class TextEncoderLite {
  encode(s: string): Uint8Array {
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0x7f;
    return out;
  }
}

/**
 * Huella de una carpeta de imágenes: `img1:<sha256 de "nombre:tamaño" de sus imágenes>`.
 * No depende de la ruta, así que mover o renombrar la carpeta conserva el progreso.
 */
export async function fingerprintImageFolder(seed: string): Promise<string> {
  return `img1:${await digestStringAsync(CryptoDigestAlgorithm.SHA256, seed)}`;
}
