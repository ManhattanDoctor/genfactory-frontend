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

export function statisticsPeriod(period: TimePeriod, offset: number, now = new Date()) {
  const parts = calendar.formatToParts(now);
  const number = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  const date = new Date(Date.UTC(number('year'), number('month') - 1, number('day')));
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
