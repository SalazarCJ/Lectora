import { Directory, File, Paths } from 'expo-file-system';
import PdfThumbnail from 'react-native-pdf-thumbnail';

import { type ByteSource } from '../parsers/byte-source.ts';
import { parseCbz } from '../parsers/cbz.ts';
import { parseEpub } from '../parsers/epub.ts';
import { type BookFormat } from '../parsers/formats.ts';
import { parseMobi } from '../parsers/mobi.ts';
import { parsePdf } from '../parsers/pdf.ts';
import { type ParsedBookMetadata } from '../parsers/types.ts';
import { sniffImage } from '../parsers/byte-source.ts';
import { withFileSource } from './file-source.ts';
import { listFolderImages } from './image-folder.ts';

export type ExtractedBook = Omit<ParsedBookMetadata, 'cover'> & {
  /** file:// de la portada guardada, o null si hay que usar la portada tipográfica. */
  coverPath: string | null;
};

/** Ancho de miniatura: nítida en una cuadrícula de 3 columnas en tablet. */
const THUMB_MAX_WIDTH = 480;
/** Caracteres por "página" para estimar la longitud de un TXT antes de abrirlo. */
const TXT_CHARS_PER_PAGE = 1800;

/**
 * Las portadas se guardan en Documents/.lectora/covers y no en Paths.cache: el sistema
 * puede vaciar la caché en cualquier momento y la biblioteca se quedaría sin portadas.
 * Pesan poco (≈30–80 KB) y el nombre lleva la huella, así que nunca quedan obsoletas.
 * La carpeta empieza por "." para que ni el escáner ni la app Archivos de iOS la muestren.
 */
export function coversDirectory(): Directory {
  const dir = new Directory(Paths.document, '.lectora', 'covers');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function coverFileName(fingerprint: string, ext: string) {
  return `${fingerprint.replace(/[^a-z0-9]/gi, '_')}.${ext}`;
}

export const CoverExtractorService = {
  /**
   * Extrae metadatos y portada de un libro. Nunca lanza por un libro dañado: devuelve lo
   * que haya podido leer y `coverPath: null` para que la UI use la portada tipográfica.
   */
  async extract(fileUri: string, format: BookFormat, fingerprint: string): Promise<ExtractedBook> {
    if (format === 'images') return extractImageFolder(fileUri, fingerprint);
    const file = new File(fileUri);

    let meta: ParsedBookMetadata = {};
    try {
      meta = await withFileSource(file, (source) => parseByFormat(format, source));
    } catch (e) {
      console.warn(`[covers] metadatos no disponibles (${format}): ${String(e)}`);
    }

    let coverPath: string | null = null;
    try {
      if (meta.cover) {
        const dest = new File(coversDirectory(), coverFileName(fingerprint, meta.cover.ext));
        await dest.write(meta.cover.bytes);
        coverPath = dest.uri;
      } else if (format === 'pdf') {
        coverPath = await renderPdfCover(fileUri, fingerprint);
      }
    } catch (e) {
      console.warn(`[covers] no se pudo guardar la portada: ${String(e)}`);
    }

    if (format === 'txt' && !meta.pageCount) {
      meta.pageCount = Math.max(1, Math.ceil(file.size / TXT_CHARS_PER_PAGE));
    }

    const { cover: _cover, ...rest } = meta;
    return { ...rest, coverPath };
  },

  /** ¿Existe aún el archivo de portada? (p. ej. tras restaurar una copia de seguridad) */
  coverExists(coverPath: string | null): boolean {
    if (!coverPath) return false;
    try {
      return new File(coverPath).exists;
    } catch {
      return false;
    }
  },

  /** Borra portadas que ya no pertenecen a ningún libro. */
  pruneCovers(keepPaths: Set<string>) {
    for (const entry of coversDirectory().list()) {
      if (entry instanceof File && !keepPaths.has(entry.uri)) {
        try {
          entry.delete();
        } catch {
          // ignorado
        }
      }
    }
  },
};

async function parseByFormat(format: BookFormat, source: ByteSource): Promise<ParsedBookMetadata> {
  switch (format) {
    case 'epub':
      return parseEpub(source);
    case 'cbz':
    case 'cbr':
    case 'zip':
      // El tipo real (ZIP o RAR) se detecta por los bytes, no por la extensión
      return parseCbz(source);
    case 'mobi':
      return parseMobi(source);
    case 'pdf':
      return parsePdf(source);
    case 'txt':
    case 'images':
      return {};
  }
}

/** Carpeta de imágenes: nº de páginas y la primera imagen como portada. */
async function extractImageFolder(dirUri: string, fingerprint: string): Promise<ExtractedBook> {
  const images = await listFolderImages(dirUri);
  let coverPath: string | null = null;
  if (images.length) {
    try {
      const bytes = await new File(images[0].uri).bytes();
      const type = sniffImage(bytes);
      if (type) {
        const dest = new File(coversDirectory(), coverFileName(fingerprint, type.ext));
        await dest.write(bytes);
        coverPath = dest.uri;
      }
    } catch (e) {
      console.warn(`[covers] portada de carpeta no disponible: ${String(e)}`);
    }
  }
  return { pageCount: images.length || undefined, coverPath };
}

/**
 * Página 1 del PDF → JPEG con el renderizador nativo (PdfRenderer / PDFKit).
 * Android acepta content:// directamente; iOS necesita file:// (es lo que da su selector).
 */
async function renderPdfCover(fileUri: string, fingerprint: string): Promise<string | null> {
  const result = await PdfThumbnail.generate(fileUri, 0, { maxWidth: THUMB_MAX_WIDTH, quality: 80 });
  const generated = new File(result.uri);
  const dest = new File(coversDirectory(), coverFileName(fingerprint, 'jpg'));
  if (dest.exists) dest.delete();
  await generated.move(dest);
  return dest.uri;
}
