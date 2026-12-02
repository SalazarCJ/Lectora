import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  annotationsToMarkdown,
  buildTxtToc,
  chunkForSpeech,
  exportFileName,
  fold,
  searchPages,
} from './reader-tools.ts';

describe('exportación a Markdown', () => {
  it('incluye título, citas ordenadas por página, notas y marcadores', () => {
    const md = annotationsToMarkdown(
      { title: 'Rayuela', author: 'Julio Cortázar' },
      [
        { text: 'Segunda cita', note: null, color: 'green', page: 40, createdAt: 2 },
        { text: '¿Encontraría a la Maga?\nLínea dos', note: 'Inicio mítico', color: 'yellow', page: 3, createdAt: 1 },
        { text: null, note: 'Nota suelta', color: 'yellow', page: 12, createdAt: 3 },
      ],
      [{ page: 7, label: 'Capítulo 7', createdAt: 1 }],
      new Date(2026, 11, 2),
    );
    assert.match(md, /^# Rayuela\n\*Julio Cortázar\*/);
    assert.match(md, /02\/12\/2026/);
    assert.ok(md.indexOf('¿Encontraría') < md.indexOf('Segunda cita'));
    assert.match(md, /> ¿Encontraría a la Maga\?\n> Línea dos\n🟨 Pág\. 3\n\n📝 Inicio mítico/);
    assert.match(md, /\*\*Pág\. 12\*\*\n\n📝 Nota suelta/);
    assert.match(md, /## Marcadores \(1\)\n\n- Pág\. 7 — Capítulo 7/);
  });

  it('libro sin notas', () => {
    assert.match(annotationsToMarkdown({ title: 'X', author: null }, [], []), /aún no tiene notas/);
  });

  it('nombre de archivo seguro', () => {
    assert.equal(exportFileName('¿Qué es: esto?/a'), '¿Qué es esto a - notas.md');
  });
});

describe('chunkForSpeech', () => {
  it('respeta el máximo y no pierde texto', () => {
    const text = 'Primera frase. ¿Segunda? ¡Tercera! '.repeat(200);
    const chunks = chunkForSpeech(text, 500);
    assert.ok(chunks.length > 1);
    assert.ok(chunks.every((c) => c.length <= 500));
    assert.equal(chunks.join(' ').replace(/\s+/g, ' '), text.replace(/\s+/g, ' ').trim());
    assert.ok(chunks.every((c) => /[.?!]$/.test(c)), 'corta al final de frase');
  });

  it('frase gigante sin puntos se corta por espacios', () => {
    const chunks = chunkForSpeech('palabra '.repeat(1000), 300);
    assert.ok(chunks.every((c) => c.length <= 300 && !c.startsWith('alabra')));
  });

  it('vacío', () => assert.deepEqual(chunkForSpeech('   \n '), []));
});

describe('búsqueda en TXT', () => {
  const pages = ['El niño corrió.\nLa CANCIÓN sonaba.', 'Otra canción más, cancion final'];

  it('sin tildes ni mayúsculas, con número de página y extracto', () => {
    const hits = searchPages(pages, 'cancion', 200, 10);
    assert.deepEqual(
      hits.map((h) => h.page),
      [1, 2, 2],
    );
    const h = hits[0];
    assert.equal(h.excerpt.slice(h.matchStart, h.matchStart + h.matchLength), 'CANCIÓN');
    assert.ok(h.excerpt.startsWith('…'));
  });

  it('consultas de menos de 2 letras no buscan', () => assert.deepEqual(searchPages(pages, 'a'), []));

  it('fold conserva longitud', () => {
    const s = 'Ñandú CANCIÓN';
    assert.equal(fold(s).length, s.length);
    assert.equal(fold(s), 'nandu cancion');
  });
});

describe('índice de TXT', () => {
  it('detecta capítulos, partes y numerales romanos', () => {
    const pages = ['Prólogo\n\nTexto', 'texto\n\nCAPÍTULO 1\n\nEra una vez', 'más', 'XIV\n\nsigue', 'Capítulo 2: El regreso\nx'];
    assert.deepEqual(buildTxtToc(pages), [
      { label: 'Prólogo', page: 1 },
      { label: 'CAPÍTULO 1', page: 2 },
      { label: 'XIV', page: 4 },
      { label: 'Capítulo 2: El regreso', page: 5 },
    ]);
  });

  it('sin encabezados claros devuelve vacío', () => {
    assert.deepEqual(buildTxtToc(['solo texto normal', 'y más texto']), []);
  });
});
