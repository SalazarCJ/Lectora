import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildFolderTree,
  collapseSelection,
  findOverlap,
  folderKeyOf,
  isSameOrInsidePath,
  subfolderLabel,
} from './folder-tree.ts';

describe('árbol de carpetas', () => {
  const paths = [
    'suelto.pdf',
    'Novelas/Cien años.epub',
    'Novelas/Clásicos/Quijote.epub',
    'Novelas/Clásicos/Celestina.pdf',
    'Cómics/Tomo 10.cbz',
    'Cómics/Tomo 2.cbz',
    'Apuntes/2024/tema 1.pdf',
  ];
  const tree = buildFolderTree(paths, 'Libros');

  it('la raíz cuenta todos los libros', () => {
    assert.deepEqual(tree[0], { path: '', name: 'Libros', depth: 0, bookCount: 7, directCount: 1 });
  });

  it('orden alfabético, cada carpeta seguida de sus subcarpetas, con totales recursivos', () => {
    assert.deepEqual(
      tree.map((n) => [n.path, n.depth, n.bookCount, n.directCount]),
      [
        ['', 0, 7, 1],
        ['Apuntes', 1, 1, 0],
        ['Apuntes/2024', 2, 1, 1],
        ['Cómics', 1, 2, 2],
        ['Novelas', 1, 3, 1],
        ['Novelas/Clásicos', 2, 2, 2],
      ],
    );
  });

  it('carpeta sin libros: solo la raíz', () => {
    assert.deepEqual(buildFolderTree([], 'X'), [{ path: '', name: 'X', depth: 0, bookCount: 0, directCount: 0 }]);
  });
});

describe('selección de carpetas', () => {
  it('quita subcarpetas ya incluidas por su carpeta padre', () => {
    assert.deepEqual(collapseSelection(['Novelas/Clásicos', 'Novelas', 'Cómics']), ['Cómics', 'Novelas']);
    assert.deepEqual(collapseSelection(['Novelas', '']), ['']);
  });

  it('no confunde prefijos de nombre con subcarpetas', () => {
    assert.equal(isSameOrInsidePath('Novelas2/a', 'Novelas'), false);
    assert.equal(isSameOrInsidePath('Novelas/a', 'Novelas'), true);
    assert.deepEqual(collapseSelection(['Novelas', 'Novelas2']), ['Novelas', 'Novelas2']);
  });

  it('etiqueta de subcarpeta', () => {
    assert.equal(subfolderLabel('Libros', ''), 'Libros');
    assert.equal(subfolderLabel('Libros', 'Novelas/Clásicos'), 'Libros › Novelas › Clásicos');
  });
});

describe('URIs de carpeta y solapamiento', () => {
  const tree = 'content://com.android.externalstorage.documents/tree/primary%3ALibros';
  const sub = `${tree}/document/primary%3ALibros%2FNovelas`;
  const other = 'content://com.android.externalstorage.documents/tree/primary%3ALibros2';

  it('decodifica árbol y documento SAF, y file://', () => {
    assert.equal(folderKeyOf(tree), 'primary:Libros');
    assert.equal(folderKeyOf(sub), 'primary:Libros/Novelas');
    assert.equal(folderKeyOf('file:///var/Documents/Mis%20libros/'), '/var/Documents/Mis libros');
  });

  it('detecta misma carpeta, subcarpeta y carpeta que contiene', () => {
    assert.deepEqual(findOverlap(tree, [tree]), { kind: 'same', uri: tree });
    assert.deepEqual(findOverlap(sub, [tree]), { kind: 'inside', uri: tree });
    assert.deepEqual(findOverlap(tree, [sub]), { kind: 'contains', uri: sub });
    assert.equal(findOverlap(other, [tree, sub]), null);
  });

  it('la raíz del almacenamiento contiene todo', () => {
    const all = 'content://com.android.externalstorage.documents/tree/primary%3A';
    assert.deepEqual(findOverlap(tree, [all]), { kind: 'inside', uri: all });
  });
});
