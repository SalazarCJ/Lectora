import { XMLParser } from 'fast-xml-parser';

import { type ByteSource, type ImageType, sniffImage } from './byte-source.ts';
import { type ParsedBookMetadata } from './types.ts';
import { utf8, ZipArchive } from './zip.ts';

/**
 * Extrae metadatos y portada de un EPUB (2 y 3) leyendo:
 *   META-INF/container.xml → ruta del OPF → <metadata> + <manifest> + <guide>.
 *
 * Orden de búsqueda de portada:
 *   1. EPUB3: <item properties="cover-image">
 *   2. EPUB2: <meta name="cover" content="ID"> → item del manifest
 *   3. <guide><reference type="cover"> → primera <img>/<image> de ese XHTML
 *   4. Primer item de imagen cuyo id/href contenga "cover"
 */

const ARRAY_TAGS = new Set([
  'rootfile',
  'item',
  'itemref',
  'meta',
  'creator',
  'title',
  'language',
  'reference',
  'description',
]);

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  textNodeName: '#text',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true,
  htmlEntities: true,
  isArray: (name) => ARRAY_TAGS.has(name),
});

type XmlNode = Record<string, unknown>;

export async function parseEpub(source: ByteSource): Promise<ParsedBookMetadata> {
  const zip = await ZipArchive.open(source);

  const containerXml = utf8(await zip.read('META-INF/container.xml'));
  const container = xml.parse(containerXml) as XmlNode;
  const rootfiles = asArray(get(container, 'container', 'rootfiles', 'rootfile'));
  const opfPath =
    rootfiles
      .map((r) => attr(r, 'full-path'))
      .find((p) => p && p.toLowerCase().endsWith('.opf')) ?? zip.names.find((n) => n.endsWith('.opf'));
  if (!opfPath) throw new Error('EPUB sin content.opf');

  const opf = xml.parse(utf8(await zip.read(opfPath))) as XmlNode;
  const pkg = (get(opf, 'package') ?? {}) as XmlNode;
  const metadata = (get(pkg, 'metadata') ?? {}) as XmlNode;
  const manifestItems = asArray(get(pkg, 'manifest', 'item')).map((it) => ({
    id: attr(it, 'id') ?? '',
    href: attr(it, 'href') ?? '',
    mediaType: attr(it, 'media-type') ?? '',
    properties: (attr(it, 'properties') ?? '').split(/\s+/),
  }));
  const opfDir = dirname(opfPath);

  const title = firstText(get(metadata, 'title'));
  const authors = asArray(get(metadata, 'creator'))
    .filter((c) => {
      const role = attr(c, 'role');
      return !role || role === 'aut';
    })
    .map(text)
    .filter(Boolean);
  const language = firstText(get(metadata, 'language'));
  const description = firstText(get(metadata, 'description'));

  // --- Portada -------------------------------------------------------------
  let coverHref: string | undefined = manifestItems.find((i) => i.properties.includes('cover-image'))?.href;

  if (!coverHref) {
    const coverId = asArray(get(metadata, 'meta')).find((m) => attr(m, 'name') === 'cover');
    const id = coverId ? attr(coverId, 'content') : undefined;
    const item = id ? manifestItems.find((i) => i.id === id) : undefined;
    if (item && (item.mediaType.startsWith('image/') || /\.(jpe?g|png|gif|webp)$/i.test(item.href))) {
      coverHref = item.href;
    }
  }

  if (!coverHref) {
    const ref = asArray(get(pkg, 'guide', 'reference')).find(
      (r) => (attr(r, 'type') ?? '').toLowerCase() === 'cover',
    );
    const pageHref = ref ? attr(ref, 'href') : undefined;
    if (pageHref) {
      const pagePath = resolvePath(opfDir, stripFragment(pageHref));
      const page = zip.find(pagePath);
      if (page) {
        const html = utf8(await zip.read(page));
        const src =
          /<img[^>]+src\s*=\s*["']([^"']+)["']/i.exec(html)?.[1] ??
          /<image[^>]+(?:xlink:)?href\s*=\s*["']([^"']+)["']/i.exec(html)?.[1];
        if (src) {
          // La ruta es relativa al XHTML, la convertimos a relativa al OPF.
          const abs = resolvePath(dirname(pagePath), src);
          coverHref = relativeTo(opfDir, abs);
        }
      }
    }
  }

  if (!coverHref) {
    coverHref = manifestItems.find(
      (i) => i.mediaType.startsWith('image/') && /cover/i.test(`${i.id} ${i.href}`),
    )?.href;
  }

  let cover: ParsedBookMetadata['cover'];
  if (coverHref) {
    const entry = zip.find(resolvePath(opfDir, stripFragment(coverHref)));
    if (entry) {
      const bytes = await zip.read(entry);
      const type: ImageType | null = sniffImage(bytes);
      if (type) cover = { bytes, ...type };
    }
  }

  return {
    title: title || undefined,
    author: authors.length ? authors.join(', ') : undefined,
    language: language || undefined,
    description: description ? stripHtml(description) : undefined,
    pageCount: undefined, // Un EPUB no tiene páginas fijas; el lector las calcula (locations).
    cover,
  };
}

// --- utilidades XML --------------------------------------------------------

function get(node: unknown, ...path: string[]): unknown {
  let cur: unknown = node;
  for (const key of path) {
    if (Array.isArray(cur)) cur = cur[0];
    if (!cur || typeof cur !== 'object') return undefined;
    cur = (cur as XmlNode)[key];
  }
  return cur;
}

function asArray(v: unknown): XmlNode[] {
  if (v == null) return [];
  return (Array.isArray(v) ? v : [v]) as XmlNode[];
}

function attr(node: unknown, name: string): string | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const v = (node as XmlNode)[`@_${name}`];
  return typeof v === 'string' ? v : undefined;
}

function text(node: unknown): string {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node).trim();
  if (typeof node === 'object') {
    const t = (node as XmlNode)['#text'];
    if (t != null) return String(t).trim();
  }
  return '';
}

function firstText(v: unknown): string {
  for (const n of asArray(v)) {
    const t = text(n);
    if (t) return t;
  }
  return '';
}

function stripHtml(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// --- utilidades de rutas dentro del ZIP -------------------------------------

function dirname(p: string): string {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

function stripFragment(href: string): string {
  return href.split('#')[0].split('?')[0];
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function resolvePath(baseDir: string, href: string): string {
  const parts = (href.startsWith('/') ? [] : baseDir.split('/')).filter(Boolean);
  for (const seg of safeDecode(href).split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

function relativeTo(baseDir: string, absPath: string): string {
  if (!baseDir) return absPath;
  const base = baseDir.split('/');
  const target = absPath.split('/');
  let i = 0;
  while (i < base.length && base[i] === target[i]) i++;
  return [...base.slice(i).map(() => '..'), ...target.slice(i)].join('/');
}
