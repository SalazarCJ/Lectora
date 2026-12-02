/**
 * Utilidades puras del lector (probadas en Node): exportación de notas, troceo de texto
 * para TTS, búsqueda e índice de capítulos en TXT.
 */

// --- Exportación a Markdown ----------------------------------------------------

export type ExportHighlight = {
  text: string | null;
  note: string | null;
  color: string;
  page: number | null;
  chapter?: string | null;
  createdAt: number;
};

export type ExportBookmark = { page: number | null; label: string | null; createdAt: number };

const COLOR_LABEL: Record<string, string> = {
  yellow: '🟨',
  green: '🟩',
  blue: '🟦',
  pink: '🟪',
};

export function annotationsToMarkdown(
  book: { title: string; author: string | null },
  highlights: ExportHighlight[],
  bookmarks: ExportBookmark[],
  exportedAt = new Date(),
): string {
  const lines: string[] = [`# ${book.title}`];
  if (book.author) lines.push(`*${book.author}*`);
  lines.push('', `> Notas exportadas desde Lectora el ${formatDate(exportedAt.getTime())}`, '');

  const sorted = [...highlights].sort((a, b) => (a.page ?? 0) - (b.page ?? 0) || a.createdAt - b.createdAt);
  if (sorted.length) {
    lines.push(`## Subrayados y notas (${sorted.length})`, '');
    let lastChapter: string | null | undefined;
    for (const h of sorted) {
      if (h.chapter && h.chapter !== lastChapter) {
        lines.push(`### ${h.chapter}`, '');
        lastChapter = h.chapter;
      }
      const where = h.page ? `Pág. ${h.page}` : '';
      if (h.text) {
        lines.push(...quote(h.text));
        lines.push(`${COLOR_LABEL[h.color] ?? ''} ${where}`.trim());
      } else if (where) {
        lines.push(`**${where}**`);
      }
      if (h.note) lines.push('', `📝 ${h.note.trim()}`);
      lines.push('');
    }
  }

  if (bookmarks.length) {
    lines.push(`## Marcadores (${bookmarks.length})`, '');
    for (const b of [...bookmarks].sort((x, y) => (x.page ?? 0) - (y.page ?? 0))) {
      lines.push(`- ${b.page ? `Pág. ${b.page}` : 'Marcador'}${b.label ? ` — ${b.label}` : ''}`);
    }
    lines.push('');
  }

  if (!sorted.length && !bookmarks.length) lines.push('*Este libro aún no tiene notas ni marcadores.*', '');
  return lines.join('\n');
}

function quote(text: string): string[] {
  return text
    .trim()
    .split(/\n+/)
    .map((l) => `> ${l.trim()}`);
}

function formatDate(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** Nombre de archivo seguro para compartir: "Cien años de soledad - notas.md" */
export function exportFileName(title: string): string {
  const safe = title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${safe || 'libro'} - notas.md`;
}

// --- TTS ------------------------------------------------------------------------

/**
 * Trocea un texto en fragmentos ≤ `max` caracteres cortando por frases (y si una frase es
 * enorme, por comas o espacios). Android limita la longitud de cada locución.
 */
export function chunkForSpeech(text: string, max = 3000): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  // Los signos de apertura (¿ ¡) van dentro de la frase: no son separadores
  const sentences = clean.match(/[^.!?…]+[.!?…]+["»”')\]]*\s*|[^.!?…]+$/g) ?? [clean];
  const chunks: string[] = [];
  let current = '';
  const push = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };
  for (const s of sentences) {
    if (s.length > max) {
      push();
      let rest = s;
      while (rest.length > max) {
        const slice = rest.slice(0, max);
        const cut = Math.max(slice.lastIndexOf(', '), slice.lastIndexOf(' '));
        const at = cut > max * 0.5 ? cut + 1 : max;
        chunks.push(rest.slice(0, at).trim());
        rest = rest.slice(at);
      }
      current = rest;
    } else if (current.length + s.length > max) {
      push();
      current = s;
    } else {
      current += s;
    }
  }
  push();
  return chunks;
}

// --- Búsqueda en TXT ------------------------------------------------------------

export type TextSearchHit = { id: string; page: number; excerpt: string; matchStart: number; matchLength: number };

/** Busca sin distinguir mayúsculas ni tildes. Devuelve extractos con contexto. */
export function searchPages(pages: string[], query: string, limit = 200, context = 50): TextSearchHit[] {
  const q = fold(query.trim());
  if (q.length < 2) return [];
  const hits: TextSearchHit[] = [];
  for (let p = 0; p < pages.length && hits.length < limit; p++) {
    const original = pages[p];
    const folded = fold(original);
    let from = 0;
    for (;;) {
      const i = folded.indexOf(q, from);
      if (i < 0 || hits.length >= limit) break;
      const start = Math.max(0, i - context);
      const end = Math.min(original.length, i + q.length + context);
      const prefix = start > 0 ? '…' : '';
      hits.push({
        id: `${p}:${i}`,
        page: p + 1,
        excerpt: `${prefix}${original.slice(start, end).replace(/\s+/g, ' ')}${end < original.length ? '…' : ''}`,
        matchStart: prefix.length + original.slice(start, i).replace(/\s+/g, ' ').length,
        matchLength: original.slice(i, i + q.length).replace(/\s+/g, ' ').length,
      });
      from = i + q.length;
    }
  }
  return hits;
}

/** Minúsculas y sin tildes, conservando la longitud (para mapear posiciones al original). */
export function fold(s: string): string {
  let out = '';
  for (const ch of s) {
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    out += (base.length === ch.length ? base : ch).toLowerCase();
  }
  return out;
}

// --- Índice de capítulos en TXT ---------------------------------------------------

export type TxtTocEntry = { label: string; page: number };

const KEYWORD_HEADING_RE =
  /^(cap[ií]tulo|chapter|parte|part|libro|book|pr[oó]logo|prologue|ep[ií]logo|epilogue|introducci[oó]n|introduction)\b.{0,70}$/i;
/** Numerales romanos solo en mayúsculas ("XIV"), para no confundir una "x" suelta. */
const ROMAN_HEADING_RE = /^[IVXLC]{1,7}\.?$/;
const NUMBER_HEADING_RE = /^\d{1,3}\.$/;

/** Detecta encabezados típicos ("Capítulo 3", "PARTE II", "XIV") como índice del TXT. */
export function buildTxtToc(pages: string[]): TxtTocEntry[] {
  const toc: TxtTocEntry[] = [];
  pages.forEach((text, i) => {
    for (const raw of text.split('\n')) {
      const line = raw.trim().replace(/\s+/g, ' ');
      if (!line) continue;
      const isHeading =
        KEYWORD_HEADING_RE.test(line) || ROMAN_HEADING_RE.test(line) || NUMBER_HEADING_RE.test(line);
      if (isHeading && toc[toc.length - 1]?.label !== line) toc.push({ label: line, page: i + 1 });
    }
  });
  return toc.length >= 2 ? toc : [];
}
