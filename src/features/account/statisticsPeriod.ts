import { TimePeriod } from '../../../.gnosis-client/coin/TimePeriod';

const zone = 'Europe/Moscow';
const calendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const zoneOffset = new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'longOffset' });

function midnight(date: Date) {
  const offset = zoneOffset.formatToParts(date).find((part) => part.type === 'timeZoneName')!.value;
  const [hours, minutes] = offset.slice(4).split(':').map(Number);
  return new Date(date.getTime() - (hours * 60 + minutes) * 60000);
}

export function formatDate(date: Date, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', ...options })
    .formatToParts(date)
    .map(({ type, value }) =>
      type === 'month' ? value.charAt(0).toLocaleUpperCase('ru-RU') + value.slice(1) : value,
    )
    .join('');
}

function calendarDate(now: Date) {
  const parts = calendar.formatToParts(now);
  const number = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return new Date(Date.UTC(number('year'), number('month') - 1, number('day')));
}

export function shiftStatisticsDate(period: TimePeriod, direction: number, anchor: Date) {
  const date = calendarDate(anchor);
  const day = date.getUTCDate();
  if (period === TimePeriod.DAY || period === TimePeriod.WEEK) {
    date.setUTCDate(day + direction * (period === TimePeriod.WEEK ? 7 : 1));
  } else {
    const months = period === TimePeriod.YEAR ? 12 : period === TimePeriod.QUARTER ? 3 : 1;
    date.setUTCMonth(date.getUTCMonth() + direction * months, 1);
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
    date.setUTCDate(Math.min(day, last.getUTCDate()));
  }
  return midnight(date);
}

export function statisticsPeriod(period: TimePeriod, offset: number, now = new Date()) {
  const date = calendarDate(now);
  function start(index: number) {
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    const day = date.getUTCDate();
    switch (period) {
      case TimePeriod.YEAR:
        return midnight(new Date(Date.UTC(year + index, 0, 1)));
      case TimePeriod.QUARTER:
        return midnight(new Date(Date.UTC(year, 3 * (Math.floor(month / 3) + index), 1)));
      case TimePeriod.MONTH:
        return midnight(new Date(Date.UTC(year, month + index, 1)));
      case TimePeriod.WEEK:
        return midnight(new Date(Date.UTC(year, month, day - ((date.getUTCDay() + 6) % 7) + index * 7)));
      case TimePeriod.DAY:
        return midnight(new Date(Date.UTC(year, month, day + index)));
    }
  }
  return { from: start(offset), to: start(offset + 1), period };
}

export const reportRanges = {
  last7: 'Последние 7 дней',
  last30: 'Последние 30 дней',
  custom: 'Произвольный период',
} as const;

export type StatisticsSelection = TimePeriod | keyof typeof reportRanges;

export function statisticsDateInput(date: Date) {
  return calendarDate(date).toISOString().slice(0, 10);
}

export function statisticsRange(
  selection: StatisticsSelection,
  date: Date,
  start: string,
  end: string,
  today: Date,
) {
  if (selection === 'last7' || selection === 'last30') {
    const week = selection === 'last7';
    return {
      from: shiftStatisticsDate(TimePeriod.DAY, week ? -6 : -29, today),
      to: shiftStatisticsDate(TimePeriod.DAY, 1, today),
      period: week ? TimePeriod.WEEK : TimePeriod.MONTH,
    };
  }
  if (selection !== 'custom') return statisticsPeriod(selection, 0, date);
  if (!start || !end) return 'Укажите обе даты.';
  if (end < start) return 'Дата окончания должна быть не раньше даты начала.';
  if (end > statisticsDateInput(today)) return 'Выберите дату окончания не позже сегодняшней.';
  const first = new Date(start + 'T00:00:00Z');
  const last = new Date(end + 'T00:00:00Z');
  const days = (+last - +first) / 86400000 + 1;
  if (!Number.isFinite(days) || days < 1) return 'Проверьте даты периода.';
  if (days > 366) return 'Выберите период не длиннее 366 дней.';
  last.setUTCDate(last.getUTCDate() + 1);
  return {
    from: midnight(first),
    to: midnight(last),
    period: days === 1 ? TimePeriod.DAY : days <= 31 ? TimePeriod.MONTH : TimePeriod.YEAR,
  };
}
