import { XMLParser } from 'fast-xml-parser';

import { type ByteSource, sniffImage } from './byte-source.ts';
import { listComicPages, openImageArchive } from './comic-archive.ts';
import { type ParsedBookMetadata } from './types.ts';
import { utf8 } from './zip.ts';

export { listComicPages };

/**
 * CBZ/ZIP/CBR/RAR de imágenes. Portada = primera imagen en orden natural.
 * Si existe ComicInfo.xml (estándar de ComicRack) se usan su título y guionista.
 * En un RAR comprimido se cuentan las páginas pero no hay portada (no se puede extraer).
 */
export async function parseCbz(source: ByteSource): Promise<ParsedBookMetadata> {
  const zip = await openImageArchive(source);
  const pages = listComicPages(zip.names);

  let title: string | undefined;
  let author: string | undefined;
  const infoEntry = zip.names.find((n) => n.toLowerCase() === 'comicinfo.xml');
  if (infoEntry) {
    try {
      const info = new XMLParser({ parseTagValue: false }).parse(utf8(await zip.read(infoEntry)));
      const ci = info?.ComicInfo ?? {};
      const series = str(ci.Series);
      const number = str(ci.Number);
      title = str(ci.Title) ?? (series ? (number ? `${series} #${number}` : series) : undefined);
      author = str(ci.Writer);
    } catch {
      // ComicInfo mal formado: lo ignoramos.
    }
  }

  let cover: ParsedBookMetadata['cover'];
  if (pages.length && zip.readable) {
    try {
      const bytes = await zip.read(pages[0]);
      const type = sniffImage(bytes);
      if (type) cover = { bytes, ...type };
    } catch {
      // portada comprimida o cifrada: portada tipográfica
    }
  }

  return { title, author, pageCount: pages.length || undefined, cover };
}

function str(v: unknown): string | undefined {
  if (v == null) return undefined;
  const s = String(v).trim();
  return s || undefined;
}
