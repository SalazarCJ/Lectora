import { XMLParser } from 'fast-xml-parser';

import { type ByteSource, sniffImage } from './byte-source.ts';
import { type ParsedBookMetadata } from './types.ts';
import { utf8, ZipArchive } from './zip.ts';

const IMAGE_RE = /\.(jpe?g|png|gif|webp)$/i;

/** Páginas de un CBZ en orden natural ("2.jpg" antes que "10.jpg"), sin basura de macOS. */
export function listComicPages(names: string[]): string[] {
  return names
    .filter((n) => IMAGE_RE.test(n))
    .filter((n) => !n.startsWith('__MACOSX/') && !n.split('/').some((seg) => seg.startsWith('.')))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

/**
 * CBZ = ZIP de imágenes. Portada = primera imagen en orden natural.
 * Si existe ComicInfo.xml (estándar de ComicRack) se usan su título y guionista.
 */
export async function parseCbz(source: ByteSource): Promise<ParsedBookMetadata> {
  const zip = await ZipArchive.open(source);
  const pages = listComicPages(zip.names);

  let title: string | undefined;
  let author: string | undefined;
  const infoEntry = zip.find('ComicInfo.xml');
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
  if (pages.length) {
    const bytes = await zip.read(pages[0]);
    const type = sniffImage(bytes);
    if (type) cover = { bytes, ...type };
  }

  return { title, author, pageCount: pages.length || undefined, cover };
}

function str(v: unknown): string | undefined {
  if (v == null) return undefined;
  const s = String(v).trim();
  return s || undefined;
}
