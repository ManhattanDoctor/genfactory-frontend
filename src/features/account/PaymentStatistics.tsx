import { StatisticsDashboard, StatisticsModels } from '../admin/StatisticsDashboard';
import { ListEmpty } from '../../components/ListEmpty';
import { LoadError } from '../../components/LoadError';
import { formatNumber } from '../../lib/formatNumber';
import { ModalFooter } from '../../components/Modal';
import { exportStatistics } from '../admin/exportStatistics';
import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { IGroupGetDtoResponse } from '../../../.gnosis-client/api/group';
import type { PaymentTransactionStatistics } from '../../../.gnosis-client/api/payment';
import { TimePeriod } from '../../../.gnosis-client/coin/TimePeriod';
import { DateControl, SelectControl } from '../../components/SelectControl';
import { Skeleton } from '../../components/Skeleton';
import { StatisticsPeriodPicker } from './StatisticsPeriodPicker';
import { SectionHeading } from '../../components/SectionHeading';
import { api } from '../../lib/api';
import { modelTitle } from '../catalog/presentation';
import { memberName } from './memberName';
import {
  formatDate,
  statisticsPeriod,
  statisticsRange,
  statisticsDateInput,
  type StatisticsSelection,
} from './statisticsPeriod';
import { transactionAmount } from './transactions';

function statisticsAmount(value: string, coinId: string, management: boolean): string {
  return transactionAmount(value, coinId, false, management && coinId === 'RUB' ? '₽' : undefined);
}

function SpendingChartSkeleton() {
  return (
    <div role="status" aria-label="Загружаем аналитику…">
      <Skeleton className="statistics-bars statistics-chart-placeholder" />
      <div className="statistics-axis" aria-hidden="true">
        <Skeleton />
        <Skeleton />
      </div>
      <div className="transaction-facts statistics-facts" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index}>
            <Skeleton />
            <Skeleton />
          </div>
        ))}
      </div>
    </div>
  );
}

function SpendingChart({
  item,
  period,
  management,
  children,
}: {
  children?: ReactNode;
  management: boolean;
  item: PaymentTransactionStatistics;
  period: TimePeriod;
}) {
  const amount = (value: string) => statisticsAmount(value, item.coinId, management);
  const options: Intl.DateTimeFormatOptions =
    period === TimePeriod.DAY
      ? { hour: '2-digit', minute: '2-digit' }
      : period === TimePeriod.YEAR || period === TimePeriod.QUARTER
        ? { month: 'long' }
        : period === TimePeriod.WEEK
          ? { day: 'numeric' }
          : { day: 'numeric', month: 'long' };
  const max = item.intervals.reduce((value, row) => Math.max(value, Number(row.amount)), 0);
  const [selected, setSelected] = useState<number>();
  const index = selected ?? item.intervals.findIndex((row) => row.transactionCount > 0);
  const point = item.intervals[index];
  return (
    <div className="statistics-chart">
      {item.intervals.length > 0 && (
        <>
          <div className="statistics-bars" role="group" aria-label="Расход по времени">
            {item.intervals.map((row, i) => {
              const label = formatDate(new Date(row.date), options);
              const title = label + ' · ' + amount(row.amount);
              return (
                <button
                  type="button"
                  key={String(row.date)}
                  aria-label={title}
                  title={title}
                  aria-pressed={i === index}
                  onClick={() => setSelected(i)}
                  onFocus={() => setSelected(i)}
                >
                  <span style={{ height: Math.max(2, max ? (Number(row.amount) / max) * 100 : 0) + '%' }} />
                </button>
              );
            })}
          </div>
          <div className="statistics-axis">
            <span>{formatDate(new Date(item.intervals[0].date), options)}</span>
            <span>{formatDate(new Date(item.intervals[item.intervals.length - 1].date), options)}</span>
          </div>
        </>
      )}
      {children}
      <dl className="transaction-facts statistics-facts" aria-live="polite">
        <div>
          <dt>Списано</dt>
          <dd>{amount(item.charged ?? item.amount)}</dd>
        </div>
        <div>
          <dt>Возвращено</dt>
          <dd>{amount(item.refunded ?? '0')}</dd>
        </div>
        <div>
          <dt>Потрачено всего</dt>
          <dd>{amount(item.amount)}</dd>
        </div>
        <div>
          <dt>Списаний всего</dt>
          <dd>{formatNumber(item.transactionCount)}</dd>
        </div>
        {management && item.providerCost !== undefined && (
          <div>
            <dt>Расходы поставщика по списаниям</dt>
            <dd>
              {item.providerCost === null
                ? 'Нет полных данных'
                : item.coinId === 'RUB'
                  ? amount(item.providerCost)
                  : transactionAmount(item.providerCost, item.coinId, true)}
            </dd>
          </div>
        )}
        {point && (
          <>
            <div>
              <dt>Потрачено</dt>
              <dd>{amount(point.amount)}</dd>
            </div>
            <div>
              <dt>Списаний</dt>
              <dd>{formatNumber(point.transactionCount)}</dd>
            </div>
          </>
        )}
      </dl>
    </div>
  );
}

interface ManagementReport {
  session: string;
  userId?: number;
  groupId?: number;
  prompt?: string;
}

export function PaymentStatistics({
  userId,
  team,
  management,
  filters,
}: {
  userId: number;
  team?: IGroupGetDtoResponse;
  management?: ManagementReport;
  filters?: ReactNode;
}) {
  const [selection, setSelection] = useState<StatisticsSelection>(TimePeriod.MONTH);
  const [date, setDate] = useState(() => new Date());
  const [initiator, setInitiator] = useState<number>();
  const today = new Date();
  const [start, setStart] = useState(() =>
    statisticsDateInput(statisticsPeriod(TimePeriod.MONTH, 0, today).from),
  );
  const [end, setEnd] = useState(() => statisticsDateInput(today));
  const range = statisticsRange(selection, date, start, end, today);
  const rangeError = typeof range === 'string' ? range : undefined;
  const { from, to, period } = typeof range === 'string' ? statisticsPeriod(TimePeriod.DAY, 0, today) : range;
  const groupId = team?.id;
  const name = (id: number) =>
    memberName(team?.members?.find((member) => member.userId === id) ?? { userId: id });
  const queryClient = useQueryClient();
  const reportKey = [
    ...(management
      ? ['management-statistics', management.session, management.userId, management.groupId]
      : groupId === undefined
        ? ['transactions', userId]
        : ['group-transactions', userId, groupId]),
    'statistics',
    from.toISOString(),
    to.toISOString(),
    period,
  ];
  const params = new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), period });
  if (management) {
    if (management.userId !== undefined) params.set('userId', String(management.userId));
    if (management.groupId !== undefined) params.set('groupId', String(management.groupId));
  } else if (groupId !== undefined && initiator !== undefined) {
    params.set('userId', String(initiator));
  }
  const filtersQuery = params.toString();
  const query = useQuery({
    queryKey: [...reportKey, initiator],
    enabled: !rangeError && !management?.prompt,
    queryFn: ({ signal }) =>
      management
        ? api.managementStatistics(filtersQuery, signal, management.session)
        : api.paymentStatistics(filtersQuery, signal, groupId),
  });
  const teamReport =
    initiator === undefined
      ? query.data
      : queryClient.getQueryData<PaymentTransactionStatistics[]>([...reportKey, undefined]);
  const reports =
    query.data?.filter((item) => item.transactionCount > 0 || /[1-9]/.test(item.refunded ?? '')) ?? [];
  const dashboard =
    management && !management.prompt && management.userId === undefined && management.groupId === undefined
      ? query.data?.find((item) => item.dashboard)?.dashboard
      : undefined;
  const memberIds = new Set(team?.members?.map((member) => member.userId));
  teamReport?.forEach((item) => item.users?.forEach((member) => memberIds.add(member.userId)));
  if (initiator !== undefined) memberIds.add(initiator);
  return (
    <section className="account-card account-list-card balance-history statistics-panel">
      <header className="transaction-filters account-list-header">
        <SectionHeading>Аналитика</SectionHeading>
        <div className="statistics-filters">
          {filters}
          {team && (
            <SelectControl
              aria-label="Участник команды"
              value={initiator ?? ''}
              onChange={(event) => setInitiator(event.target.value ? Number(event.target.value) : undefined)}
            >
              <option value="">Все участники</option>
              {Array.from(memberIds, (id) => (
                <option key={id} value={id}>
                  {name(id)}
                </option>
              ))}
            </SelectControl>
          )}
          <StatisticsPeriodPicker
            period={period}
            date={date}
            from={from}
            to={to}
            selection={selection}
            management={!!management}
            onPeriodChange={setSelection}
            onDateChange={setDate}
          />
        </div>
      </header>
      {management && selection === 'custom' && (
        <div className="statistics-custom-range" role="group" aria-label="Даты отчёта">
          <DateControl
            aria-label="Дата начала"
            value={start}
            max={statisticsDateInput(today)}
            onChange={(event) => setStart(event.target.value)}
          />
          <DateControl
            aria-label="Дата окончания"
            value={end}
            max={statisticsDateInput(today)}
            onChange={(event) => setEnd(event.target.value)}
          />
        </div>
      )}
      {rangeError ? (
        <p className="transaction-empty" role="status">
          {rangeError}
        </p>
      ) : management?.prompt ? (
        <p className="transaction-empty">{management.prompt}</p>
      ) : query.isPending ? (
        <SpendingChartSkeleton />
      ) : query.isError ? (
        <LoadError title="Не удалось загрузить аналитику" onRetry={() => void query.refetch()} />
      ) : (
        <>
          {!reports.length && <ListEmpty title="За этот период списаний нет." />}
          {reports.map((item, index) => (
            <article key={item.coinId} className="statistics-currency">
              <SpendingChart
                key={JSON.stringify([from, to, period, initiator, management?.userId, management?.groupId])}
                management={!!management}
                item={item}
                period={period}
              >
                {index === 0 && dashboard && <StatisticsDashboard dashboard={dashboard} />}
              </SpendingChart>
              {!(dashboard && item.dashboard) && (
                <ul className="statistics-list" aria-label="Расход по моделям">
                  {item.models.map((model) => (
                    <li key={JSON.stringify(model.reference) ?? 'unknown'}>
                      <span>
                        {model.reference
                          ? modelTitle({ reference: model.reference, name: model.reference.model })
                          : 'Без разбивки'}
                      </span>
                      <b>{statisticsAmount(model.amount, item.coinId, !!management)}</b>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}
          {!reports.length && dashboard && <StatisticsDashboard dashboard={dashboard} />}
          {dashboard && <StatisticsModels models={dashboard.models} />}
          {reports.length > 0 && (
            <ModalFooter className="statistics-footer">
              <button
                type="button"
                className="button"
                disabled={query.isFetching}
                onClick={() =>
                  exportStatistics(reports, from, to, {
                    management: !!management,
                    groupId: management?.groupId ?? groupId,
                    userId: management ? management.userId : team ? initiator : userId,
                    memberName: team ? name : undefined,
                  })
                }
              >
                Экспорт в CSV
              </button>
            </ModalFooter>
          )}
        </>
      )}
    </section>
  );
}
