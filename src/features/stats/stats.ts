/**
 * Estadísticas de lectura a partir de las sesiones (`reading_sessions`). Funciones puras:
 * los días se cuentan en la hora local del dispositivo.
 */

export type SessionLike = { startedAt: number; durationMs: number; pagesRead: number };

export type WeekStat = { start: number; pages: number; ms: number };

export type ReadingStats = {
  /** Días seguidos con lectura, terminando hoy (o ayer, si hoy aún no se ha leído). */
  streakDays: number;
  longestStreak: number;
  readToday: boolean;
  totalMs: number;
  totalPages: number;
  todayMs: number;
  /** Páginas por hora de lectura (null si aún no hay tiempo suficiente). */
  pagesPerHour: number | null;
  /** Últimas `weeks` semanas (lunes a domingo), de la más antigua a la actual. */
  weeks: WeekStat[];
  sessions: number;
};

/** Por debajo de 10 minutos en total, la velocidad no es representativa. */
const MIN_MS_FOR_SPEED = 10 * 60_000;

/** Clave de día local, p. ej. "2026-12-02". */
export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Medianoche local del día de `ts`. */
export function startOfDay(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Lunes 00:00 local de la semana de `ts`. */
export function startOfWeek(ts: number): number {
  const d = new Date(startOfDay(ts));
  const dow = (d.getDay() + 6) % 7; // lunes = 0
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow).getTime();
}

/** Día local anterior (robusto ante cambios de horario de verano). */
function previousDay(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1).getTime();
}

function addWeeks(ts: number, n: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n * 7).getTime();
}

export function computeStats(sessions: SessionLike[], now: number = Date.now(), weeks = 8): ReadingStats {
  const days = new Set<string>();
  let totalMs = 0;
  let totalPages = 0;
  let todayMs = 0;
  const today = dayKey(now);

  const firstWeek = addWeeks(startOfWeek(now), -(weeks - 1));
  const weekStats: WeekStat[] = Array.from({ length: weeks }, (_, i) => ({
    start: addWeeks(firstWeek, i),
    pages: 0,
    ms: 0,
  }));

  for (const s of sessions) {
    const ms = Math.max(0, s.durationMs);
    const pages = Math.max(0, s.pagesRead);
    totalMs += ms;
    totalPages += pages;
    const key = dayKey(s.startedAt);
    days.add(key);
    if (key === today) todayMs += ms;

    if (s.startedAt >= firstWeek) {
      const ws = startOfWeek(s.startedAt);
      const w = weekStats.find((x) => x.start === ws);
      if (w) {
        w.pages += pages;
        w.ms += ms;
      }
    }
  }

  // Racha actual: hacia atrás desde hoy; si hoy no hay lectura, desde ayer
  const readToday = days.has(today);
  let streakDays = 0;
  let cursor = readToday ? startOfDay(now) : previousDay(startOfDay(now));
  while (days.has(dayKey(cursor))) {
    streakDays++;
    cursor = previousDay(cursor);
  }

  // Racha más larga
  let longestStreak = 0;
  const sorted = [...days].sort();
  let run = 0;
  let prev: string | null = null;
  for (const key of sorted) {
    if (prev && dayKey(previousDay(parseDayKey(key))) === prev) run++;
    else run = 1;
    longestStreak = Math.max(longestStreak, run);
    prev = key;
  }

  const pagesPerHour = totalMs >= MIN_MS_FOR_SPEED ? Math.round((totalPages / totalMs) * 3_600_000) : null;

  return {
    streakDays,
    longestStreak,
    readToday,
    totalMs,
    totalPages,
    todayMs,
    pagesPerHour,
    weeks: weekStats,
    sessions: sessions.length,
  };
}

function parseDayKey(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

/** "3 h 25 min", "45 min", "0 min". */
export function formatDuration(ms: number): string {
  const totalMin = Math.round(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}
