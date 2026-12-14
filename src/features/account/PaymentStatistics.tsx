import { VideoEstimateStatistics } from '../admin/VideoEstimateStatistics';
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
import { request } from '../../lib/api';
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

function SpendingChart({ item, period }: { item: PaymentTransactionStatistics; period: TimePeriod }) {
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
              const title = label + ' · ' + transactionAmount(row.amount, item.coinId);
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
      <dl className="transaction-facts statistics-facts" aria-live="polite">
        <div>
          <dt>Потрачено всего</dt>
          <dd>{transactionAmount(item.amount, item.coinId)}</dd>
        </div>
        <div>
          <dt>Списаний всего</dt>
          <dd>{formatNumber(item.transactionCount)}</dd>
        </div>
        {point && (
          <>
            <div>
              <dt>Потрачено</dt>
              <dd>{transactionAmount(point.amount, item.coinId)}</dd>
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
  const managementParams = new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), period });
  if (management?.userId !== undefined) managementParams.set('userId', String(management.userId));
  if (management?.groupId !== undefined) managementParams.set('groupId', String(management.groupId));
  const query = useQuery({
    queryKey: [...reportKey, initiator],
    enabled: !rangeError && !management?.prompt,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), period });
      if (management) {
        return request<PaymentTransactionStatistics[]>(
          `/management/paymentTransaction/statistics?${managementParams}`,
          { signal },
          management.session,
        );
      }
      if (groupId !== undefined && initiator !== undefined) params.set('userId', String(initiator));
      const path = groupId === undefined ? '/paymentTransaction' : `/group/${groupId}/paymentTransaction`;
      return request<PaymentTransactionStatistics[]>(`${path}/statistics?${params}`, { signal });
    },
  });
  const teamReport =
    initiator === undefined
      ? query.data
      : queryClient.getQueryData<PaymentTransactionStatistics[]>([...reportKey, undefined]);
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
          {query.data.map((item) => (
            <article key={item.coinId} className="statistics-currency">
              {item.transactionCount === 0 ? (
                <div className="transaction-empty">
                  <p>За этот период списаний нет.</p>
                </div>
              ) : (
                <>
                  <SpendingChart
                    key={JSON.stringify([
                      from,
                      to,
                      period,
                      initiator,
                      management?.userId,
                      management?.groupId,
                    ])}
                    item={item}
                    period={period}
                  />
                  <ul className="statistics-list" aria-label="Расход по моделям">
                    {item.models.map((model) => (
                      <li key={JSON.stringify(model.reference) ?? 'unknown'}>
                        <span>
                          {model.reference
                            ? modelTitle({ reference: model.reference, name: model.reference.model })
                            : 'Без разбивки'}
                        </span>
                        <b>{transactionAmount(model.amount, item.coinId)}</b>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </article>
          ))}
          {management && (
            <VideoEstimateStatistics session={management.session} params={managementParams.toString()} />
          )}
          {management && query.data.some((item) => item.transactionCount > 0) && (
            <ModalFooter className="statistics-footer">
              <button
                type="button"
                className="button"
                onClick={() =>
                  exportStatistics(
                    query.data,
                    from,
                    to,
                    management.groupId !== undefined
                      ? 'group-' + management.groupId
                      : management.userId !== undefined
                        ? 'user-' + management.userId
                        : 'all',
                  )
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
