import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { strToU8, zipSync } from 'fflate';

import { bufferSource } from './byte-source.ts';
import { parseCbz } from './cbz.ts';
import { comicChapters, listComicPages, openImageArchive } from './comic-archive.ts';
import { decodeRar4Name, RarArchive, RarUnsupportedError, readVint } from './rar.ts';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(60).fill(7)]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(60).fill(3)]);

function concat(...parts: (Uint8Array | number[])[]): Uint8Array {
  const arrays = parts.map((p) => (p instanceof Uint8Array ? p : new Uint8Array(p)));
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of arrays) {
    out.set(a, o);
    o += a.length;
  }
  return out;
}
const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
function vint(v: number): number[] {
  const out: number[] = [];
  do {
    let b = v % 128;
    v = Math.floor(v / 128);
    if (v > 0) b |= 0x80;
    out.push(b);
  } while (v > 0);
  return out;
}

/** RAR 4 con entradas "store" (o con otro método si se indica). */
function rar4(files: { name: string | Uint8Array; data: Uint8Array; method?: number; flags?: number }[]) {
  const sig = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00];
  const main = [0, 0, 0x73, ...u16(0), ...u16(13), 0, 0, 0, 0, 0, 0];
  const blocks = files.map((f) => {
    const name = typeof f.name === 'string' ? strToU8(f.name) : f.name;
    const headSize = 32 + name.length;
    const header = [
      0, 0, 0x74, ...u16(0x8000 | (f.flags ?? 0)), ...u16(headSize),
      ...u32(f.data.length), ...u32(f.data.length), 2, ...u32(0), ...u32(0), 29, f.method ?? 0x30,
      ...u16(name.length), ...u32(0x20),
    ];
    return concat(header, name, f.data);
  });
  const end = [0, 0, 0x7b, ...u16(0x4000), ...u16(7)];
  return concat(sig, main, ...blocks, end);
}

/** RAR 5 con entradas "store" (o comprimidas si `compressed`). */
function rar5(files: { name: string; data: Uint8Array; compressed?: boolean; dir?: boolean }[]) {
  const sig = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00];
  const block = (fields: number[], data: Uint8Array = new Uint8Array(0)) =>
    concat([0, 0, 0, 0], vint(fields.length), fields, data);
  const main = block([1, 0, 0]);
  const entries = files.map((f) => {
    const name = [...strToU8(f.name)];
    const fields = [
      2, 0x02, ...vint(f.data.length),
      ...vint(f.dir ? 1 : 0), ...vint(f.data.length), 0,
      ...vint(f.compressed ? 3 << 7 : 0), 0, ...vint(name.length), ...name,
    ];
    return block(fields, f.data);
  });
  return concat(sig, main, ...entries, block([5, 0, 0]));
}

describe('RAR', () => {
  it('vint de RAR 5', () => {
    assert.deepEqual(readVint(new Uint8Array([0x05]), 0), { value: 5, next: 1 });
    assert.deepEqual(readVint(new Uint8Array([0x80, 0x03]), 0), { value: 384, next: 2 });
  });

  it('RAR 4 "store": lista y lee páginas, con rutas de Windows', async () => {
    const rar = await RarArchive.open(
      bufferSource(rar4([{ name: 'Cap 1\\02.jpg', data: PNG }, { name: 'Cap 1\\01.jpg', data: JPEG }])),
    );
    assert.deepEqual(rar.names.sort(), ['Cap 1/01.jpg', 'Cap 1/02.jpg']);
    assert.equal(rar.readable, true);
    assert.deepEqual(await rar.read('Cap 1/01.jpg'), JPEG);
  });

  it('RAR 4 comprimido o cifrado: se lista pero no se lee', async () => {
    const rar = await RarArchive.open(
      bufferSource(rar4([{ name: 'a.jpg', data: JPEG, method: 0x33 }, { name: 'b.jpg', data: JPEG, flags: 0x04 }])),
    );
    assert.equal(rar.readable, false);
    await assert.rejects(rar.read('a.jpg'), (e) => e instanceof RarUnsupportedError && e.reason === 'compressed');
    await assert.rejects(rar.read('b.jpg'), (e) => e instanceof RarUnsupportedError && e.reason === 'encrypted');
  });

  it('RAR 4: nombre Unicode codificado', () => {
    const field = new Uint8Array([0x61, 0x3f, 0x00, 0x00, 0x20, 0x61, 0xf1, 0x00]);
    assert.equal(decodeRar4Name(field, true), 'añ');
  });

  it('RAR 5 "store", carpetas ignoradas y entradas comprimidas detectadas', async () => {
    const rar = await RarArchive.open(
      bufferSource(
        rar5([
          { name: 'Tomo', data: new Uint8Array(0), dir: true },
          { name: 'Tomo/10.png', data: PNG },
          { name: 'Tomo/2.jpg', data: JPEG, compressed: true },
        ]),
      ),
    );
    assert.deepEqual(rar.names, ['Tomo/10.png', 'Tomo/2.jpg']);
    assert.deepEqual(await rar.read('Tomo/10.png'), PNG);
    await assert.rejects(rar.read('Tomo/2.jpg'), RarUnsupportedError);
  });
});

describe('archivos de imágenes', () => {
  it('detecta el tipo por los bytes: un .cbr que es ZIP se abre como ZIP', async () => {
    const zip = zipSync({ 'b.jpg': JPEG, 'a.png': PNG });
    const archive = await openImageArchive(bufferSource(zip));
    assert.equal(archive.kind, 'zip');
    const rar = await openImageArchive(bufferSource(rar4([{ name: 'x.jpg', data: JPEG }])));
    assert.equal(rar.kind, 'rar');
    await assert.rejects(openImageArchive(bufferSource(new Uint8Array(20))));
  });

  it('orden natural, raíz primero, sin basura; admite BMP/TIFF/AVIF', () => {
    assert.deepEqual(
      listComicPages([
        'Cap 10/1.jpg',
        'Cap 2/10.jpg',
        'Cap 2/2.jpg',
        'portada.png',
        '__MACOSX/Cap 2/._2.jpg',
        'Cap 2/.oculta.jpg',
        'notas.txt',
        'extra/a.BMP',
        'extra/b.tiff',
        'extra/c.avif',
      ]),
      ['portada.png', 'Cap 2/2.jpg', 'Cap 2/10.jpg', 'Cap 10/1.jpg', 'extra/a.BMP', 'extra/b.tiff', 'extra/c.avif'],
    );
  });

  it('capítulos a partir de subcarpetas, sin el prefijo común', () => {
    const pages = ['Serie/Cap 1/1.jpg', 'Serie/Cap 1/2.jpg', 'Serie/Cap 2/1.jpg', 'Serie/Cap 2/Extra/1.jpg'];
    assert.deepEqual(comicChapters(pages), [
      { label: 'Cap 1', page: 1, depth: 0 },
      { label: 'Cap 2', page: 3, depth: 0 },
      { label: 'Extra', page: 4, depth: 1 },
    ]);
    assert.deepEqual(comicChapters(['a/1.jpg', 'a/2.jpg']), []);
    assert.deepEqual(comicChapters(['0.jpg', 'c/1.jpg']), [
      { label: 'Inicio', page: 1, depth: 0 },
      { label: 'c', page: 2, depth: 0 },
    ]);
  });

  it('CBR "store": portada y nº de páginas', async () => {
    const meta = await parseCbz(bufferSource(rar5([{ name: '2.png', data: PNG }, { name: '1.jpg', data: JPEG }])));
    assert.equal(meta.pageCount, 2);
    assert.equal(meta.cover?.ext, 'jpg');
  });

  it('CBR comprimido: páginas contadas, sin portada', async () => {
    const meta = await parseCbz(bufferSource(rar5([{ name: '1.jpg', data: JPEG, compressed: true }])));
    assert.equal(meta.pageCount, 1);
    assert.equal(meta.cover, undefined);
  });
});
