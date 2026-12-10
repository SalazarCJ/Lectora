import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { bookMenuActions } from './book-menu.ts';
import { type LibraryItem } from './library-selectors.ts';

const item = (patch: Partial<LibraryItem> = {}): LibraryItem => ({
  id: 'b1',
  title: 'Libro',
  author: null,
  fileName: 'libro.pdf',
  format: 'pdf',
  status: 'unread',
  isFavorite: false,
  isMissing: false,
  rootId: 'r1',
  relativePath: 'Novelas/libro.pdf',
  totalPages: 100,
  addedAt: 1,
  coverPath: null,
  coverKind: 'generated',
  progress: null,
  ...patch,
});

describe('menú contextual del libro', () => {
  it('acciones en orden, con etiquetas según el estado', () => {
    assert.deepEqual(
      bookMenuActions(item()).map((a) => [a.id, a.label]),
      [
        ['open', 'Empezar a leer'],
        ['details', 'Ver detalles y progreso'],
        ['favorite', 'Añadir a favoritos'],
        ['finished', 'Marcar como terminado'],
        ['folder', 'Ver en su carpeta'],
        ['hide', 'Ocultar de la biblioteca'],
      ],
    );
  });

  it('favorito, leyendo y terminado cambian las etiquetas', () => {
    const reading = bookMenuActions(
      item({ isFavorite: true, progress: { currentPage: 5, totalPages: 100, percentage: 5, lastReadAt: 1 } }),
    );
    assert.equal(reading[0].label, 'Continuar leyendo');
    assert.equal(reading[2].label, 'Quitar de favoritos');
    const finished = bookMenuActions(item({ status: 'finished' }));
    assert.equal(finished[0].label, 'Leer de nuevo');
    assert.equal(finished[3].label, 'Marcar como no leído');
  });

  it('archivo eliminado: no se puede abrir; sin carpeta: no hay "Ver en su carpeta"', () => {
    const actions = bookMenuActions(item({ isMissing: true, rootId: null }));
    assert.equal(actions[0].disabled, true);
    assert.equal(actions.some((a) => a.id === 'folder'), false);
  });

  it('ocultar pide confirmación', () => {
    assert.equal(bookMenuActions(item()).find((a) => a.id === 'hide')?.confirm, true);
  });
});
