import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type FolderBook, missingBooks, ORPHANS_KEY, parentPathOf, summarizeFolders } from './folder-summary.ts';

const book = (id: string, patch: Partial<FolderBook> = {}): FolderBook => ({
  id,
  title: id,
  author: null,
  fileName: `${id}.pdf`,
  relativePath: `${id}.pdf`,
  format: 'pdf',
  rootId: 'r1',
  isMissing: false,
  isHidden: false,
  missingSince: null,
  ...patch,
});

const roots = [
  { id: 'r1', uri: 'u1', label: 'Novelas', lastScanAt: 1 },
  { id: 'r2', uri: 'u2', label: 'Cómics', lastScanAt: null },
];

describe('carpetas escaneadas', () => {
  const books = [
    book('b', { relativePath: 'Sub/b.pdf' }),
    book('a', { isHidden: true }),
    book('c', { isMissing: true, missingSince: 10 }),
    book('d', { rootId: 'r2' }),
    book('e', { rootId: null, isMissing: true, missingSince: 20 }),
    book('f', { rootId: 'borrada' }),
  ];
  const sections = summarizeFolders(roots, books);

  it('una sección por carpeta, por nombre, y "Sin carpeta" al final', () => {
    assert.deepEqual(
      sections.map((s) => [s.key, s.label, s.total, s.hidden, s.missing]),
      [
        ['r2', 'Cómics', 1, 0, 0],
        ['r1', 'Novelas', 3, 1, 1],
        [ORPHANS_KEY, 'Sin carpeta', 2, 0, 1],
      ],
    );
  });

  it('libros ordenados por ruta dentro de la carpeta', () => {
    assert.deepEqual(
      sections[1].books.map((b) => b.id),
      ['a', 'c', 'b'],
    );
  });

  it('carpeta sin libros también aparece', () => {
    const only = summarizeFolders(roots, []);
    assert.equal(only.length, 2);
    assert.equal(only[0].total, 0);
  });

  it('movidos o eliminados, más recientes primero', () => {
    assert.deepEqual(
      missingBooks(books).map((b) => b.id),
      ['e', 'c'],
    );
  });

  it('ruta de la subcarpeta', () => {
    assert.equal(parentPathOf('a.pdf'), '');
    assert.equal(parentPathOf('Novelas/Clásicos/a.pdf'), 'Novelas › Clásicos');
  });
});
