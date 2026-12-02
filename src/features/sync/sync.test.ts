import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { computeStats, dayKey, formatDuration, startOfWeek } from '../stats/stats.ts';
import {
  maxServerTime,
  num,
  PULL_OVERLAP_MS,
  pullSince,
  retryDelayMs,
  shouldApplyRemote,
  storagePathFor,
} from './sync-rules.ts';

describe('sync rules', () => {
  it('last-write-wins', () => {
    assert.equal(shouldApplyRemote(null, 1), true);
    assert.equal(shouldApplyRemote({ updatedAt: 100 }, 200), true);
    assert.equal(shouldApplyRemote({ updatedAt: 200 }, 100), false);
    assert.equal(shouldApplyRemote({ updatedAt: 200 }, 200), false);
  });

  it('pull watermark with overlap', () => {
    assert.equal(pullSince(null), null);
    const w = '2026-12-02T10:00:00.000Z';
    assert.equal(Date.parse(pullSince(w)!), Date.parse(w) - PULL_OVERLAP_MS);
    assert.equal(
      maxServerTime([{ server_updated_at: '2026-12-02T10:00:01.5+00:00' }, { server_updated_at: '2026-12-01T00:00:00Z' }], w),
      '2026-12-02T10:00:01.5+00:00',
    );
    assert.equal(maxServerTime([], w), w);
  });

  it('backoff and storage path', () => {
    assert.equal(retryDelayMs(1), 15_000);
    assert.equal(retryDelayMs(3), 60_000);
    assert.equal(retryDelayMs(50), 600_000);
    assert.equal(storagePathFor('u1', 'v1:ab/cd', 'Mi Libro.EPUB', 'epub'), 'u1/v1_ab_cd.epub');
    assert.equal(num('1765000000000'), 1765000000000);
    assert.equal(num(null), null);
  });
});

describe('stats', () => {
  const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
  const s = (ts: number, min: number, pages: number) => ({ startedAt: ts, durationMs: min * 60_000, pagesRead: pages });

  it('streak counts back from today, or from yesterday if not read yet', () => {
    const now = at(2026, 12, 2, 20);
    const sessions = [s(at(2026, 12, 2), 30, 20), s(at(2026, 12, 1), 20, 10), s(at(2026, 11, 30), 10, 5), s(at(2026, 11, 27), 10, 5)];
    const r = computeStats(sessions, now);
    assert.equal(r.streakDays, 3);
    assert.equal(r.readToday, true);
    assert.equal(r.longestStreak, 3);

    const r2 = computeStats(sessions.slice(1), now);
    assert.equal(r2.streakDays, 2); // ayer y anteayer: la racha sigue viva
    assert.equal(r2.readToday, false);

    const r3 = computeStats(sessions.slice(2), now);
    assert.equal(r3.streakDays, 0);
  });

  it('streak crosses month boundaries', () => {
    const now = at(2026, 3, 1);
    const r = computeStats([s(at(2026, 2, 27), 5, 1), s(at(2026, 2, 28), 5, 1), s(at(2026, 3, 1), 5, 1)], now);
    assert.equal(r.streakDays, 3);
  });

  it('totals, speed and weekly buckets', () => {
    const now = at(2026, 12, 2); // miércoles
    const r = computeStats([s(at(2026, 12, 1), 60, 40), s(at(2026, 11, 24), 30, 20), s(at(2025, 1, 1), 30, 30)], now, 8);
    assert.equal(r.totalPages, 90);
    assert.equal(r.totalMs, 120 * 60_000);
    assert.equal(r.pagesPerHour, 45);
    assert.equal(r.weeks.length, 8);
    assert.equal(r.weeks[7].start, startOfWeek(now));
    assert.equal(new Date(r.weeks[7].start).getDay(), 1); // lunes
    assert.equal(r.weeks[7].pages, 40);
    assert.equal(r.weeks[6].pages, 20);
    assert.equal(r.weeks.reduce((a, w) => a + w.pages, 0), 60); // 2025 queda fuera
  });

  it('speed needs enough time; formatting', () => {
    assert.equal(computeStats([s(Date.now(), 5, 10)]).pagesPerHour, null);
    assert.equal(formatDuration(0), '0 min');
    assert.equal(formatDuration(45 * 60_000), '45 min');
    assert.equal(formatDuration(205 * 60_000), '3 h 25 min');
    assert.equal(formatDuration(120 * 60_000), '2 h');
    assert.equal(dayKey(at(2026, 1, 5)), '2026-01-05');
  });
});
