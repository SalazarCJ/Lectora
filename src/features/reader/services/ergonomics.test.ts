import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  chapterKeyAt,
  formatRemaining,
  pdfSideInset,
  sleepTimerExpired,
  startSleepTimer,
  tapAction,
} from './ergonomics.ts';

describe('zonas táctiles', () => {
  const W = 400;
  it('lados: izquierda anterior, derecha siguiente, centro menú', () => {
    assert.equal(tapAction(20, W, 'sides'), 'prev');
    assert.equal(tapAction(380, W, 'sides'), 'next');
    assert.equal(tapAction(200, W, 'sides'), 'menu');
  });
  it('invertido y ambos avanzan', () => {
    assert.equal(tapAction(20, W, 'inverted'), 'next');
    assert.equal(tapAction(380, W, 'inverted'), 'prev');
    assert.equal(tapAction(20, W, 'forward'), 'next');
    assert.equal(tapAction(380, W, 'forward'), 'next');
    assert.equal(tapAction(200, W, 'forward'), 'menu');
  });
  it('desactivado o sin coordenada: siempre menú', () => {
    assert.equal(tapAction(20, W, 'off'), 'menu');
    assert.equal(tapAction(null, W, 'sides'), 'menu');
    assert.equal(tapAction(20, 0, 'sides'), 'menu');
  });
});

describe('temporizador de sueño', () => {
  it('por tiempo', () => {
    const t = startSleepTimer(15, 1000, null)!;
    assert.equal(sleepTimerExpired(t, 1000 + 14 * 60_000, null), false);
    assert.equal(sleepTimerExpired(t, 1000 + 15 * 60_000, null), true);
  });
  it('fin de capítulo: necesita saber el capítulo y vence al cambiar', () => {
    assert.equal(startSleepTimer('chapter', 0, null), null);
    const t = startSleepTimer('chapter', 0, 'cap1.xhtml')!;
    assert.equal(sleepTimerExpired(t, 0, 'cap1.xhtml'), false);
    assert.equal(sleepTimerExpired(t, 0, null), false);
    assert.equal(sleepTimerExpired(t, 0, 'cap2.xhtml'), true);
  });
  it('tiempo restante', () => {
    assert.equal(formatRemaining(15 * 60_000), '15:00');
    assert.equal(formatRemaining(61_500), '1:02');
    assert.equal(formatRemaining(-5), '0:00');
  });
});

describe('capítulo actual', () => {
  const toc = [{ page: 3 }, { page: 10 }, {}, { page: 20 }];
  it('EPUB usa el href', () => {
    assert.equal(chapterKeyAt({ page: 5, chapterHref: 'c.xhtml' }, toc), 'c.xhtml');
  });
  it('PDF/TXT usa la última entrada del índice alcanzada', () => {
    assert.equal(chapterKeyAt({ page: 1 }, toc), 'toc:start');
    assert.equal(chapterKeyAt({ page: 12 }, toc), 'toc:1');
    assert.equal(chapterKeyAt({ page: 25 }, toc), 'toc:3');
  });
  it('sin índice no se sabe', () => {
    assert.equal(chapterKeyAt({ page: 5 }, []), null);
    assert.equal(chapterKeyAt(null, toc), null);
  });
});

describe('encuadre del PDF', () => {
  it('sin margen en móvil ni con medidas inválidas', () => {
    assert.equal(pdfSideInset(390), 0);
    assert.equal(pdfSideInset(599), 0);
    assert.equal(pdfSideInset(0), 0);
    assert.equal(pdfSideInset(Number.NaN), 0);
  });
  it('margen moderado y acotado en pantallas anchas', () => {
    assert.equal(pdfSideInset(600), 24);
    assert.equal(pdfSideInset(820), 33);
    assert.equal(pdfSideInset(1366), 48);
  });
});
