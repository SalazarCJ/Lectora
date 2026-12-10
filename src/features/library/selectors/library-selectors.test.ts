import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  countByFilter,
  type LibraryItem,
  matchesQuery,
  pageLabelOf,
  percentOf,
  readingStateOf,
  resumePageOf,
  lastReadLabelOf,
  selectLibrary,
} from './library-selectors.ts';

function book(overrides: Partial<LibraryItem> = {}): LibraryItem {
  return {
    id: overrides.id ?? Math.random().toString(36),
    title: 'Libro',
    author: null,
    fileName: 'libro.epub',
    format: 'epub',
    status: 'unread',
    isFavorite: false,
    isMissing: false,
    totalPages: null,
    addedAt: 1000,
    coverPath: null,
    coverKind: 'generated',
    progress: null,
    ...overrides,
  };
}

const progress = (percentage: number, currentPage: number, totalPages: number | null = 304, lastReadAt = 5000) => ({
  percentage,
  currentPage,
  totalPages,
  lastReadAt,
});

describe('estado y etiquetas', () => {
  it('sin progreso = no leído; con avance = leyendo; status finished manda', () => {
    assert.equal(readingStateOf(book()), 'unread');
    assert.equal(readingStateOf(book({ progress: progress(0.2, 1) })), 'reading');
    assert.equal(readingStateOf(book({ status: 'finished', progress: progress(80, 200) })), 'finished');
  });

  it('porcentaje: 1% mínimo si empezó, 99% máximo si no terminó', () => {
    assert.equal(percentOf(book()), 0);
    assert.equal(percentOf(book({ progress: progress(0.3, 1) })), 1);
    assert.equal(percentOf(book({ progress: progress(42.4, 128) })), 42);
    assert.equal(percentOf(book({ progress: progress(99.9, 303) })), 99);
    assert.equal(percentOf(book({ status: 'finished' })), 100);
  });

  it('páginas: "Pág. X de Y" leyendo, "N págs." si no, null si se desconoce', () => {
    assert.equal(pageLabelOf(book({ progress: progress(42, 128) })), 'Pág. 128 de 304');
    assert.equal(pageLabelOf(book({ progress: progress(10, 0, null) })), 'Pág. 1');
    assert.equal(pageLabelOf(book({ totalPages: 250 })), '250 págs.');
    assert.equal(pageLabelOf(book()), null);
    // el total del progreso (p. ej. locations de EPUB) tiene prioridad sobre el del archivo
    assert.equal(pageLabelOf(book({ totalPages: 10, progress: progress(50, 20, 40) })), 'Pág. 20 de 40');
  });
});

describe('vista previa', () => {
  it('página donde se quedó', () => {
    assert.equal(resumePageOf(book()), null);
    assert.deepEqual(resumePageOf(book({ progress: progress(40, 120, 300) })), { page: 120, total: 300 });
    assert.equal(resumePageOf(book({ status: 'finished', progress: progress(100, 300, 300) })), null);
  });

  it('última lectura', () => {
    const now = new Date(2026, 5, 10, 18, 0).getTime();
    const at = (d: number, h = 12) => new Date(2026, 5, d, h).getTime();
    assert.equal(lastReadLabelOf(book(), now), null);
    assert.equal(lastReadLabelOf(book({ progress: progress(10, 1, 10, at(10, 9)) }), now), 'Hoy');
    assert.equal(lastReadLabelOf(book({ progress: progress(10, 1, 10, at(9, 23)) }), now), 'Ayer');
    assert.equal(lastReadLabelOf(book({ progress: progress(10, 1, 10, at(7)) }), now), 'Hace 3 días');
    assert.equal(lastReadLabelOf(book({ progress: progress(10, 1, 10, at(1)) }), now), '1/6/2026');
  });
});

describe('filtros, búsqueda y orden', () => {
  const items = [
    book({ id: 'a', title: 'Cien años de soledad', author: 'Gabriel García Márquez', addedAt: 1 }),
    book({ id: 'b', title: 'Rayuela', author: 'Julio Cortázar', progress: progress(30, 90, 300, 9000), addedAt: 2 }),
    book({ id: 'c', title: 'Ficciones', author: 'Borges', status: 'finished', isFavorite: true, addedAt: 3 }),
    book({ id: 'd', title: 'Perdido', isMissing: true, addedAt: 99 }),
    book({ id: 'e', title: 'Nuevo', addedAt: 50 }),
  ];

  it('búsqueda sin tildes, por varias palabras y por nombre de archivo', () => {
    assert.ok(matchesQuery(items[0], 'garcia'));
    assert.ok(matchesQuery(items[0], 'soledad márquez'));
    assert.ok(!matchesQuery(items[0], 'soledad borges'));
    assert.ok(matchesQuery(book({ fileName: 'saga_dune_01.pdf' }), 'dune'));
    assert.ok(matchesQuery(items[0], '   '));
  });

  it('filtros', () => {
    assert.deepEqual(selectLibrary(items, 'reading', '').map((i) => i.id), ['b']);
    assert.deepEqual(selectLibrary(items, 'finished', '').map((i) => i.id), ['c']);
    assert.deepEqual(selectLibrary(items, 'favorites', '').map((i) => i.id), ['c']);
    assert.deepEqual(selectLibrary(items, 'unread', '').map((i) => i.id).sort(), ['a', 'd', 'e']);
  });

  it('orden: leído recientemente → añadido recientemente → no disponibles al final', () => {
    assert.deepEqual(selectLibrary(items, 'all', '').map((i) => i.id), ['b', 'e', 'c', 'a', 'd']);
  });

  it('contadores', () => {
    assert.deepEqual(countByFilter(items), { all: 5, reading: 1, unread: 3, finished: 1, favorites: 1, comics: 0 });
  });
});
