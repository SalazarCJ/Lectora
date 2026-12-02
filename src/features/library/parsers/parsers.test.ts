/**
 * Tests de los parsers (Node puro, sin React Native):
 *   npm run test:parsers
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { strToU8, zipSync } from 'fflate';

import { bufferSource } from './byte-source.ts';
import { listComicPages, parseCbz } from './cbz.ts';
import { parseEpub, resolvePath } from './epub.ts';
import { formatFromFileName, parseFileName } from './file-name.ts';
import { paletteFor } from './generated-cover.ts';
import { parseMobi } from './mobi.ts';
import { extractPdfInfo, parsePdf } from './pdf.ts';
import { ZipArchive } from './zip.ts';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(60).fill(7)]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(60).fill(3)]);

const container = (opf: string) =>
  `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
   <rootfiles><rootfile full-path="${opf}" media-type="application/oebps-package+xml"/></rootfiles></container>`;

function epub(files: Record<string, Uint8Array | string>) {
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
  };
  for (const [k, v] of Object.entries(files)) entries[k] = [typeof v === 'string' ? strToU8(v) : v, { level: 6 }];
  return bufferSource(zipSync(entries));
}

describe('ZipArchive', () => {
  it('lee entradas stored y deflate desde el directorio central', async () => {
    const data = zipSync({
      'a.txt': [strToU8('hola'), { level: 0 }],
      'dir/b.txt': [strToU8('mundo '.repeat(500)), { level: 9 }],
    });
    const zip = await ZipArchive.open(bufferSource(data));
    assert.deepEqual(zip.names.sort(), ['a.txt', 'dir/b.txt']);
    assert.equal(new TextDecoder().decode(await zip.read('a.txt')), 'hola');
    assert.equal(new TextDecoder().decode(await zip.read('DIR/B.TXT')), 'mundo '.repeat(500));
  });

  it('rechaza archivos que no son ZIP', async () => {
    await assert.rejects(ZipArchive.open(bufferSource(new Uint8Array(100))), /EOCD/);
  });
});

describe('parseEpub', () => {
  it('EPUB3: properties="cover-image", varios autores, descripción con HTML', async () => {
    const opf = `<?xml version="1.0"?>
      <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
          <dc:title>Cien años de soledad</dc:title>
          <dc:creator id="c1">Gabriel García Márquez</dc:creator>
          <dc:creator id="c2">Otro Autor</dc:creator>
          <dc:language>es</dc:language>
          <dc:description>&lt;p&gt;Una novela &amp; más&lt;/p&gt;</dc:description>
        </metadata>
        <manifest>
          <item id="img" href="images/Portada%20final.jpg" media-type="image/jpeg" properties="cover-image"/>
          <item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
        </manifest>
      </package>`;
    const meta = await parseEpub(
      epub({
        'META-INF/container.xml': container('OEBPS/content.opf'),
        'OEBPS/content.opf': opf,
        'OEBPS/images/Portada final.jpg': JPEG,
      }),
    );
    assert.equal(meta.title, 'Cien años de soledad');
    assert.equal(meta.author, 'Gabriel García Márquez, Otro Autor');
    assert.equal(meta.language, 'es');
    assert.equal(meta.description, 'Una novela & más');
    assert.equal(meta.cover?.mediaType, 'image/jpeg');
    assert.equal(meta.cover?.bytes.length, JPEG.length);
  });

  it('EPUB2: <meta name="cover">, ignora creadores que no son autores', async () => {
    const opf = `<package xmlns="http://www.idpf.org/2007/opf" xmlns:opf="http://www.idpf.org/2007/opf" version="2.0">
        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
          <dc:title>Ficciones</dc:title>
          <dc:creator opf:role="aut">Jorge Luis Borges</dc:creator>
          <dc:creator opf:role="trl">Traductor</dc:creator>
          <meta name="cover" content="cover-id"/>
        </metadata>
        <manifest><item id="cover-id" href="../cover.png" media-type="image/png"/></manifest>
      </package>`;
    const meta = await parseEpub(
      epub({ 'META-INF/container.xml': container('OPS/book.opf'), 'OPS/book.opf': opf, 'cover.png': PNG }),
    );
    assert.equal(meta.title, 'Ficciones');
    assert.equal(meta.author, 'Jorge Luis Borges');
    assert.equal(meta.cover?.ext, 'png');
  });

  it('portada desde <guide> → XHTML con <img>', async () => {
    const opf = `<package version="2.0"><metadata><title>Sin meta cover</title></metadata>
        <manifest><item id="p" href="Text/cover.xhtml" media-type="application/xhtml+xml"/></manifest>
        <guide><reference type="cover" href="Text/cover.xhtml#top" title="Cover"/></guide></package>`;
    const meta = await parseEpub(
      epub({
        'META-INF/container.xml': container('content.opf'),
        'content.opf': opf,
        'Text/cover.xhtml': '<html><body><div><img alt="" src="../Images/c.jpg"/></div></body></html>',
        'Images/c.jpg': JPEG,
      }),
    );
    assert.equal(meta.title, 'Sin meta cover');
    assert.equal(meta.cover?.ext, 'jpg');
  });

  it('EPUB sin portada devuelve cover undefined', async () => {
    const meta = await parseEpub(
      epub({
        'META-INF/container.xml': container('a.opf'),
        'a.opf': '<package><metadata><title>X</title></metadata><manifest/></package>',
      }),
    );
    assert.equal(meta.cover, undefined);
  });

  it('resolvePath maneja .., / y %20', () => {
    assert.equal(resolvePath('OEBPS/Text', '../Images/a%20b.jpg'), 'OEBPS/Images/a b.jpg');
    assert.equal(resolvePath('OEBPS', '/root.jpg'), 'root.jpg');
    assert.equal(resolvePath('', 'x/./y.png'), 'x/y.png');
  });
});

describe('parseCbz', () => {
  it('ordena páginas en orden natural e ignora __MACOSX y ocultos', () => {
    assert.deepEqual(
      listComicPages(['10.jpg', '2.jpg', '__MACOSX/._1.jpg', '.thumb.png', '1.JPG', 'notes.txt']),
      ['1.JPG', '2.jpg', '10.jpg'],
    );
  });

  it('portada = primera página; usa ComicInfo.xml', async () => {
    const data = zipSync({
      'p10.png': PNG,
      'p2.jpg': JPEG,
      'ComicInfo.xml': strToU8('<ComicInfo><Series>Mafalda</Series><Number>3</Number><Writer>Quino</Writer></ComicInfo>'),
    });
    const meta = await parseCbz(bufferSource(data));
    assert.equal(meta.pageCount, 2);
    assert.equal(meta.cover?.ext, 'jpg');
    assert.equal(meta.title, 'Mafalda #3');
    assert.equal(meta.author, 'Quino');
  });
});

/** Construye un MOBI mínimo: PDB + registro 0 (PalmDOC + MOBI + EXTH) + texto + imagen. */
function buildMobi(opts: { title: string; author: string; encoding: number; fullName: string }) {
  const enc = (s: string) =>
    opts.encoding === 65001 ? strToU8(s) : Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

  const exthRecs = [
    [100, enc(opts.author)],
    [503, enc(opts.title)],
    [201, Uint8Array.from(u32(0))],
  ] as const;
  const exthBody = exthRecs.flatMap(([t, d]) => [...u32(t), ...u32(d.length + 8), ...d]);
  const exth = [...strToU8('EXTH'), ...u32(12 + exthBody.length), ...u32(exthRecs.length), ...exthBody];

  const mobiLen = 232;
  const fullName = enc(opts.fullName);
  const rec0 = new Uint8Array(16 + mobiLen + exth.length + fullName.length + 4);
  rec0.set(strToU8('MOBI'), 16);
  rec0.set(u32(mobiLen), 20);
  rec0.set(u32(opts.encoding), 28);
  const fullNameOffset = 16 + mobiLen + exth.length;
  rec0.set(u32(fullNameOffset), 84);
  rec0.set(u32(fullName.length), 88);
  rec0.set(u32(2), 108); // primer registro de imagen
  rec0.set(u32(0x40), 128); // hay EXTH
  rec0.set(exth, 16 + mobiLen);
  rec0.set(fullName, fullNameOffset);

  const records = [rec0, strToU8('texto del libro'), JPEG];
  const header = new Uint8Array(78 + records.length * 8 + 2);
  header.set(strToU8('mi_libro'), 0);
  header.set(strToU8('BOOKMOBI'), 60);
  header[76] = 0;
  header[77] = records.length;
  let offset = header.length;
  records.forEach((r, i) => {
    header.set(u32(offset), 78 + i * 8);
    offset += r.length;
  });
  const out = new Uint8Array(offset);
  out.set(header, 0);
  let p = header.length;
  for (const r of records) {
    out.set(r, p);
    p += r.length;
  }
  return out;
}

describe('parseMobi', () => {
  it('lee EXTH (título, autor) y la portada del registro de imagen (UTF-8)', async () => {
    const data = buildMobi({ title: 'Rayuela', author: 'Julio Cortázar', encoding: 65001, fullName: 'Rayuela (full)' });
    const meta = await parseMobi(bufferSource(data));
    assert.equal(meta.title, 'Rayuela');
    assert.equal(meta.author, 'Julio Cortázar');
    assert.equal(meta.cover?.ext, 'jpg');
  });

  it('decodifica CP1252', async () => {
    const data = buildMobi({ title: 'Caf\xe9 \x93Lit\x94', author: 'A', encoding: 1252, fullName: 'x' });
    const meta = await parseMobi(bufferSource(data));
    assert.equal(meta.title, 'Café “Lit”');
  });

  it('rechaza archivos que no son PalmDB', async () => {
    await assert.rejects(parseMobi(bufferSource(new Uint8Array(200))), /PalmDB/);
  });
});

describe('parsePdf', () => {
  it('nº de páginas desde /Linearized', () => {
    assert.equal(extractPdfInfo('%PDF-1.6\n1 0 obj <</Linearized 1/L 9999/H [ 1 2 ]/O 5/E 100/N 304/T 900>>').pageCount, 304);
  });

  it('nº de páginas = mayor /Count de los /Pages; título literal y UTF-16 hex', () => {
    const pdf = `%PDF-1.4
      2 0 obj << /Type /Pages /Kids [3 0 R 4 0 R] /Count 12 >> endobj
      5 0 obj << /Type /Pages /Parent 2 0 R /Count 4 >> endobj
      6 0 obj << /Type /Page /Parent 5 0 R >> endobj
      9 0 obj << /Title (El \\(gran\\) libro) /Author <FEFF004D0061007200ED0061> >> endobj`;
    const info = extractPdfInfo(pdf);
    assert.equal(info.pageCount, 12);
    assert.equal(info.title, 'El (gran) libro');
    assert.equal(info.author, 'María');
  });

  it('descarta títulos basura', () => {
    assert.equal(extractPdfInfo('%PDF-1.4 << /Title (Microsoft Word - tesis.docx) >>').title, undefined);
    assert.equal(extractPdfInfo('%PDF-1.4 << /Title (capitulo1.indd) >>').title, undefined);
  });

  it('parsePdf valida la cabecera', async () => {
    await assert.rejects(parsePdf(bufferSource(strToU8('hola'))), /PDF/);
    const ok = await parsePdf(bufferSource(strToU8('%PDF-1.7\n<< /Type /Pages /Count 3 >>')));
    assert.equal(ok.pageCount, 3);
  });
});

describe('nombres de archivo', () => {
  it('detecta formato por extensión', () => {
    assert.equal(formatFromFileName('a.EPUB'), 'epub');
    assert.equal(formatFromFileName('a.azw3'), 'mobi');
    assert.equal(formatFromFileName('a.docx'), null);
  });

  it('extrae autor y título', () => {
    assert.deepEqual(parseFileName('Isabel Allende - La casa de los espíritus.epub'), {
      author: 'Isabel Allende',
      title: 'La casa de los espíritus',
    });
    assert.deepEqual(parseFileName('El_principito_(Saint-Exupery).pdf'), {
      title: 'El principito',
      author: 'Saint-Exupery',
    });
    assert.deepEqual(parseFileName('Dune (1965) [epub].epub'), { title: 'Dune (1965)' });
    assert.deepEqual(parseFileName('Harry.Potter.Y.La.Piedra.pdf'), { title: 'Harry Potter Y La Piedra' });
  });

  it('paleta determinista', () => {
    assert.deepEqual(paletteFor('Dune', 'Herbert'), paletteFor('Dune', 'Herbert'));
  });
});

describe('decodeText (TXT)', async () => {
  const { decodeText, isValidUtf8 } = await import('./text-encoding.ts');
  it('UTF-8, CP1252, UTF-16 y saltos de línea', () => {
    assert.equal(decodeText(strToU8('Año\r\nñandú')), 'Año\nñandú');
    assert.equal(decodeText(Uint8Array.from([0x41, 0xf1, 0x6f, 0x20, 0x93, 0x78, 0x94])), 'Año “x”');
    assert.equal(decodeText(Uint8Array.from([0xff, 0xfe, 0x48, 0x00, 0xed, 0x00])), 'Hí');
    assert.ok(isValidUtf8(strToU8('€ ñ 😀')));
    assert.ok(!isValidUtf8(Uint8Array.from([0xc3])));
  });
});
