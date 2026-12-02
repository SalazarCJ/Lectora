import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { nextStatus, paginateText, percentageFromPage, pickNewest, sessionPagesRead } from './progress-math.ts';

describe('progreso', () => {
  it('estado: unread → reading → finished; finished se mantiene', () => {
    assert.equal(nextStatus('unread', { page: 1, totalPages: 10, percentage: 0 }), 'unread');
    assert.equal(nextStatus('unread', { page: 2, totalPages: 10, percentage: 11 }), 'reading');
    assert.equal(nextStatus('reading', { page: 10, totalPages: 10, percentage: 100 }), 'finished');
    assert.equal(nextStatus('reading', { page: 300, totalPages: 304, percentage: 98, atEnd: true }), 'finished');
    assert.equal(nextStatus('finished', { page: 1, totalPages: 10, percentage: 0 }), 'finished');
  });

  it('porcentaje desde página: 1ª = 0 %, última = 100 %', () => {
    assert.equal(percentageFromPage(1, 304), 0);
    assert.equal(percentageFromPage(304, 304), 100);
    assert.equal(Math.round(percentageFromPage(128, 304)), 42);
    assert.equal(percentageFromPage(1, 1), 100);
    assert.equal(percentageFromPage(5, null), 0);
  });

  it('gana la posición guardada más reciente', () => {
    const a = { savedAt: 10, page: 1 };
    const b = { savedAt: 20, page: 2 };
    assert.equal(pickNewest(a, b), b);
    assert.equal(pickNewest(null, a), a);
    assert.equal(pickNewest(a, null), a);
  });

  it('páginas leídas en una sesión', () => {
    assert.equal(sessionPagesRead(10, 25), 15);
    assert.equal(sessionPagesRead(10, 4), 0);
  });
});

describe('paginateText', () => {
  it('no pierde texto y corta en párrafos', () => {
    const para = 'Lorem ipsum dolor sit amet. '.repeat(20).trim();
    const text = Array.from({ length: 30 }, (_, i) => `${i} ${para}`).join('\n\n');
    const pages = paginateText(text, 1800);
    assert.ok(pages.length > 5);
    assert.ok(pages.every((p) => p.length <= 1800));
    assert.equal(pages.join('').replace(/\n/g, '').length, text.replace(/\n/g, '').length);
    // Cada página (salvo quizá la primera) empieza al inicio de un párrafo
    assert.ok(pages.slice(1).every((p) => /^\d+ Lorem/.test(p)));
  });

  it('texto sin saltos se corta en espacios; texto vacío = 1 página', () => {
    const pages = paginateText('palabra '.repeat(1000), 500);
    assert.ok(pages.every((p) => !p.startsWith('alabra')));
    assert.deepEqual(paginateText(''), ['']);
  });
});
