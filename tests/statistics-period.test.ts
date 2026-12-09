import { expect, it } from 'vitest';
import { TimePeriod } from '../.gnosis-client/coin/TimePeriod';
import { statisticsPeriod } from '../src/features/account/statisticsPeriod';

it.each([
  [TimePeriod.DAY, 0, '2026-11-30T21:00:00.000Z', '2026-12-01T21:00:00.000Z'],
  [TimePeriod.WEEK, 0, '2026-11-29T21:00:00.000Z', '2026-12-06T21:00:00.000Z'],
  [TimePeriod.MONTH, -1, '2026-10-31T21:00:00.000Z', '2026-11-30T21:00:00.000Z'],
  [TimePeriod.YEAR, 0, '2025-12-31T21:00:00.000Z', '2026-12-31T21:00:00.000Z'],
] as const)('uses Moscow calendar boundaries for %s', (period, offset, from, to) => {
  const range = statisticsPeriod(period, offset, new Date('2026-11-30T21:01:00Z'));
  expect(range.from.toISOString()).toBe(from);
  expect(range.to.toISOString()).toBe(to);
});
