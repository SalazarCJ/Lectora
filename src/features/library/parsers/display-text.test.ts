import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { cleanDisplayText, displayTextOr, pdfDocDecode } from './display-text.ts';

describe('texto para mostrar', () => {
  it('conserva tildes, eñes, signos españoles y emoji completos', () => {
    assert.equal(cleanDisplayText('¿Cien años de soledad? «Ñandú» — 📚'), '¿Cien años de soledad? «Ñandú» — 📚');
  });

  it('quita controles C0/C1, reemplazo, uso privado y formato invisible', () => {
    assert.equal(cleanDisplayText('El\u0000 libro\u0085\uFFFD\uE000\u200B\uFEFF'), 'El libro');
    assert.equal(cleanDisplayText('A\u202Eb\u200Fc'), 'Abc');
  });

  it('quita sustitutos sueltos sin romper los pares válidos', () => {
    assert.equal(cleanDisplayText('a\uD83Db\uDE00c😀'), 'abc😀');
    assert.equal(cleanDisplayText('x󰀀y'), 'xy'); // uso privado suplementario
  });

  it('normaliza a NFC y colapsa espacios', () => {
    assert.equal(cleanDisplayText('Cancio\u0301n\t\n  de\u00A0cuna '), 'Canción de cuna');
    assert.equal(cleanDisplayText('\u0301\u0301Hola'), 'Hola');
  });

  it('respaldo cuando no queda nada legible', () => {
    assert.equal(cleanDisplayText(null), '');
    assert.equal(displayTextOr('\uFFFD\u0000', 'archivo.pdf'), 'archivo.pdf');
    assert.equal(displayTextOr('Título', 'archivo.pdf'), 'Título');
  });
});

describe('PDFDocEncoding', () => {
  it('mapea comillas, guiones, viñetas y euro; Latin-1 igual', () => {
    assert.equal(pdfDocDecode('\x8dHola\x8e \x84 \x80 \xa0 \xe1'), '“Hola” — • € á');
  });
});
