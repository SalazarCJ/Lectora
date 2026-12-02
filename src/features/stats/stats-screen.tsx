import { and, count, eq, isNull } from 'drizzle-orm';
import { BookCheck, Clock, Flame, Gauge, Trophy } from 'lucide-react-native';
import { type ReactNode, useMemo } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/components/screen-header';
import { db } from '@/db/client';
import { books, readingSessions } from '@/db/schema';
import { useLiveSelect } from '@/db/use-live-select';

import { computeStats, formatDuration, type WeekStat } from './stats.ts';

const ACCENT = '#B4532A';
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Estadísticas: racha, tiempo total, páginas por semana y velocidad (págs/hora). */
export function StatsScreen() {
  const { data } = useLiveSelect(
    async () => ({
      sessions: db
        .select({
          startedAt: readingSessions.startedAt,
          durationMs: readingSessions.durationMs,
          pagesRead: readingSessions.pagesRead,
        })
        .from(readingSessions)
        .all(),
      finished:
        db
          .select({ n: count() })
          .from(books)
          .where(and(eq(books.status, 'finished'), isNull(books.deletedAt)))
          .get()?.n ?? 0,
    }),
    ['reading_sessions', 'books'],
    { sessions: [], finished: 0 },
  );

  const stats = useMemo(() => computeStats(data.sessions), [data.sessions]);

  return (
    <SafeAreaView className="flex-1 bg-paper dark:bg-paper-dark" edges={['top', 'left', 'right']}>
      <ScreenHeader title="Estadísticas" />
      <ScrollView contentContainerClassName="gap-4 px-5 pb-12 pt-3">
        {/* Racha */}
        <View className="flex-row items-center gap-4 rounded-2xl bg-accent-soft p-5 dark:bg-accent/20">
          <Flame size={40} color={ACCENT} fill={stats.streakDays ? ACCENT : 'transparent'} />
          <View className="flex-1">
            <Text className="font-serif text-3xl font-semibold text-ink dark:text-ink-dark">
              {stats.streakDays} {stats.streakDays === 1 ? 'día' : 'días'}
            </Text>
            <Text className="text-sm text-ink-muted dark:text-ink-dark/70">
              {stats.streakDays === 0
                ? 'Lee hoy para empezar una racha.'
                : stats.readToday
                  ? 'de racha. ¡Hoy ya has leído!'
                  : 'de racha. Lee hoy para no perderla.'}
            </Text>
          </View>
        </View>

        <View className="flex-row gap-3">
          <Tile icon={<Clock size={18} color={ACCENT} />} label="Tiempo total" value={formatDuration(stats.totalMs)} />
          <Tile icon={<Clock size={18} color={ACCENT} />} label="Hoy" value={formatDuration(stats.todayMs)} />
        </View>
        <View className="flex-row gap-3">
          <Tile
            icon={<Gauge size={18} color={ACCENT} />}
            label="Velocidad"
            value={stats.pagesPerHour != null ? `${stats.pagesPerHour} págs/h` : '—'}
          />
          <Tile icon={<BookCheck size={18} color={ACCENT} />} label="Terminados" value={String(data.finished)} />
        </View>
        <View className="flex-row gap-3">
          <Tile icon={<Trophy size={18} color={ACCENT} />} label="Mejor racha" value={`${stats.longestStreak} días`} />
          <Tile label="Páginas leídas" value={stats.totalPages.toLocaleString()} />
        </View>

        <WeeklyChart weeks={stats.weeks} />

        {stats.sessions === 0 ? (
          <Text className="text-center text-sm leading-5 text-ink-muted">
            Las estadísticas se llenan solas mientras lees. Cuentan las sesiones de 15 segundos o más.
          </Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Tile({ icon, label, value }: { icon?: ReactNode; label: string; value: string }) {
  return (
    <View className="flex-1 gap-1.5 rounded-2xl bg-black/[0.04] p-4 dark:bg-white/[0.06]">
      <View className="flex-row items-center gap-1.5">
        {icon}
        <Text className="text-xs text-ink-muted">{label}</Text>
      </View>
      <Text className="text-xl font-semibold text-ink dark:text-ink-dark">{value}</Text>
    </View>
  );
}

/** Barras de páginas por semana (las últimas 8). La semana actual va resaltada. */
function WeeklyChart({ weeks }: { weeks: WeekStat[] }) {
  const max = Math.max(1, ...weeks.map((w) => w.pages));
  const thisWeek = weeks.at(-1);
  return (
    <View className="gap-3 rounded-2xl bg-black/[0.04] p-4 dark:bg-white/[0.06]">
      <View className="flex-row items-baseline justify-between">
        <Text className="text-[15px] font-semibold text-ink dark:text-ink-dark">Páginas por semana</Text>
        <Text className="text-xs text-ink-muted">Esta semana: {thisWeek?.pages ?? 0}</Text>
      </View>
      <View
        className="h-36 flex-row items-end gap-2"
        accessible
        accessibilityLabel={`Páginas por semana: ${weeks.map((w) => `${weekLabel(w.start)}, ${w.pages}`).join('; ')}`}>
        {weeks.map((w, i) => {
          const current = i === weeks.length - 1;
          return (
            <View key={w.start} className="flex-1 items-center justify-end gap-1" style={{ height: '100%' }}>
              {w.pages ? <Text className="text-[10px] text-ink-muted">{w.pages}</Text> : null}
              <View
                className="w-full rounded-md"
                style={{
                  height: `${Math.max(2, (w.pages / max) * 80)}%`,
                  backgroundColor: current ? ACCENT : `${ACCENT}55`,
                }}
              />
            </View>
          );
        })}
      </View>
      <View className="flex-row gap-2">
        {weeks.map((w) => (
          <Text key={w.start} numberOfLines={1} className="flex-1 text-center text-[10px] text-ink-muted">
            {weekLabel(w.start)}
          </Text>
        ))}
      </View>
    </View>
  );
}

function weekLabel(ts: number): string {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
