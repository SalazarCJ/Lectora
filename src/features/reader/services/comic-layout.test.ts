import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildSpreads,
  nextRotation,
  pageBox,
  sanitizeComicView,
  spreadIndexOf,
  toDisplayIndex,
  trimScale,
  verticalItemHeight,
  visualOrder,
} from './comic-layout.ts';
import { applyReadingDirection } from './ergonomics.ts';

describe('vista de cómic', () => {
  it('1 página y vertical: una página por pantalla', () => {
    assert.deepEqual(buildSpreads(3, 'single'), [[0], [1], [2]]);
    assert.deepEqual(buildSpreads(2, 'vertical'), [[0], [1]]);
    assert.deepEqual(buildSpreads(0, 'double'), []);
  });

  it('2 páginas: portada sola y luego de dos en dos', () => {
    assert.deepEqual(buildSpreads(6, 'double'), [[0], [1, 2], [3, 4], [5]]);
    assert.deepEqual(buildSpreads(5, 'double'), [[0], [1, 2], [3, 4]]);
  });

  it('busca la pantalla de una página', () => {
    const s = buildSpreads(6, 'double');
    assert.equal(spreadIndexOf(s, 0), 0);
    assert.equal(spreadIndexOf(s, 4), 2);
    assert.equal(spreadIndexOf(s, 99), 3);
  });

  it('derecha a izquierda: orden visual invertido y simétrico', () => {
    assert.equal(toDisplayIndex(0, 5, 'rtl'), 4);
    assert.equal(toDisplayIndex(toDisplayIndex(1, 5, 'rtl'), 5, 'rtl'), 1);
    assert.equal(toDisplayIndex(2, 5, 'ltr'), 2);
    assert.deepEqual(visualOrder([1, 2], 'rtl'), [2, 1]);
    assert.deepEqual(visualOrder([1, 2], 'ltr'), [1, 2]);
  });

  it('las zonas táctiles se invierten en manga', () => {
    assert.equal(applyReadingDirection('next', true), 'prev');
    assert.equal(applyReadingDirection('prev', true), 'next');
    assert.equal(applyReadingDirection('menu', true), 'menu');
    assert.equal(applyReadingDirection('next', false), 'next');
  });

  it('recorte de márgenes', () => {
    assert.equal(trimScale(0), 1);
    assert.ok(Math.abs(trimScale(10 as 0) - 1.25) < 1e-9);
  });

  it('ajuste a página y a ancho, con y sin rotación', () => {
    assert.deepEqual(pageBox(400, 700, 1.5, 'page', 0), {
      boxWidth: 400,
      boxHeight: 700,
      imageWidth: 400,
      imageHeight: 700,
      scrolls: false,
    });
    assert.deepEqual(pageBox(400, 500, 1.5, 'width', 0), {
      boxWidth: 400,
      boxHeight: 600,
      imageWidth: 400,
      imageHeight: 600,
      scrolls: true,
    });
    // Girada 90°: una página vertical se ve apaisada (más baja que la pantalla)
    const r = pageBox(400, 700, 1.5, 'width', 90);
    assert.equal(r.boxHeight, 700);
    assert.equal(r.scrolls, false);
    assert.deepEqual([r.imageWidth, r.imageHeight], [267, 400]);
    assert.deepEqual(
      [pageBox(400, 700, null, 'page', 270).imageWidth, pageBox(400, 700, null, 'page', 270).imageHeight],
      [700, 400],
    );
  });

  it('alto en lectura vertical', () => {
    assert.equal(verticalItemHeight(400, 1.5, 0), 600);
    assert.equal(verticalItemHeight(400, 2, 90), 200);
    assert.equal(verticalItemHeight(400, null, 0), 568);
  });

  it('rotación cíclica y valores guardados inválidos', () => {
    assert.equal(nextRotation(270), 0);
    assert.equal(nextRotation(90), 180);
    assert.deepEqual(sanitizeComicView({ layout: 'x', trim: 8, direction: 'rtl' }), {
      layout: 'single',
      direction: 'rtl',
      fit: 'page',
      trim: 8,
      rotation: 0,
    });
  });
});
