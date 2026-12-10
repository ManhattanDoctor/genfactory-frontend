import { ChevronLeft, ChevronRight } from 'lucide-react';
import { TimePeriod } from '../../../.gnosis-client/coin/TimePeriod';
import { SelectControl } from '../../components/SelectControl';
import { formatDate, shiftStatisticsDate, reportRanges, type StatisticsSelection } from './statisticsPeriod';

const periods: Record<TimePeriod, string> = {
  [TimePeriod.DAY]: 'День',
  [TimePeriod.WEEK]: 'Неделя',
  [TimePeriod.MONTH]: 'Месяц',
  [TimePeriod.QUARTER]: 'Квартал',
  [TimePeriod.YEAR]: 'Год',
};

function periodLabel(period: TimePeriod, from: Date, to: Date) {
  switch (period) {
    case TimePeriod.DAY:
      return formatDate(from, { day: '2-digit', month: '2-digit', year: 'numeric' });
    case TimePeriod.WEEK:
      return (
        formatDate(from, { day: '2-digit', month: '2-digit' }) +
        ' – ' +
        formatDate(new Date(+to - 1), { day: '2-digit', month: '2-digit', year: 'numeric' })
      );
    case TimePeriod.MONTH:
      return formatDate(from, { month: 'long', year: 'numeric' });
    case TimePeriod.QUARTER:
      return (
        Math.ceil(Number(formatDate(from, { month: 'numeric' })) / 3) +
        ' квартал ' +
        formatDate(from, { year: 'numeric' })
      );
    case TimePeriod.YEAR:
      return formatDate(from, { year: 'numeric' });
  }
}

export function StatisticsPeriodPicker({
  period,
  date,
  from,
  to,
  selection,
  management,
  onPeriodChange,
  onDateChange,
}: {
  period: TimePeriod;
  date: Date;
  from: Date;
  to: Date;
  selection: StatisticsSelection;
  management: boolean;
  onPeriodChange: (value: StatisticsSelection) => void;
  onDateChange: (value: Date) => void;
}) {
  const calendarMode = !(selection in reportRanges);
  const move = (direction: number) =>
    onDateChange(new Date(Math.min(+shiftStatisticsDate(period, direction, date), Date.now())));
  return (
    <div className="statistics-date-navigation" role="group" aria-label="Выбор даты">
      {calendarMode && (
        <button type="button" className="icon-button" aria-label="Предыдущий период" onClick={() => move(-1)}>
          <ChevronLeft />
        </button>
      )}
      <SelectControl
        aria-label="Период аналитики"
        value={calendarMode ? '' : selection}
        onChange={(event) => onPeriodChange(event.target.value as StatisticsSelection)}
      >
        {calendarMode && <option value="">{periodLabel(period, from, to)}</option>}
        {(Object.keys(periods) as TimePeriod[]).map((value) => (
          <option key={value} value={value} disabled={value === selection}>
            {periods[value]}
          </option>
        ))}
        {management &&
          Object.entries(reportRanges).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
      </SelectControl>
      {calendarMode && (
        <button
          type="button"
          className="icon-button"
          aria-label="Следующий период"
          disabled={+to > Date.now()}
          onClick={() => move(1)}
        >
          <ChevronRight />
        </button>
      )}
    </div>
  );
}
