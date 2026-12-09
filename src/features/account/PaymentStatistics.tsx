import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { IGroupGetDtoResponse } from '../../../.gnosis-client/api/group';
import type { PaymentTransactionStatistics } from '../../../.gnosis-client/api/payment';
import { TimePeriod } from '../../../.gnosis-client/coin/TimePeriod';
import { LoadingRows } from '../../components/Skeleton';
import { StatisticsPeriodPicker } from './StatisticsPeriodPicker';
import { SectionHeading } from '../../components/SectionHeading';
import { request } from '../../lib/api';
import { modelTitle } from '../catalog/presentation';
import { memberName } from './memberName';
import { formatDate, statisticsPeriod } from './statisticsPeriod';
import { transactionAmount } from './transactions';

function SpendingChart({ item, period }: { item: PaymentTransactionStatistics; period: TimePeriod }) {
  const options: Intl.DateTimeFormatOptions =
    period === TimePeriod.DAY
      ? { hour: '2-digit', minute: '2-digit' }
      : period === TimePeriod.YEAR || period === TimePeriod.QUARTER
        ? { month: 'long' }
        : { day: 'numeric', month: 'long' };
  const max = item.intervals.reduce((value, row) => Math.max(value, Number(row.amount)), 0);
  const [selected, setSelected] = useState<number>();
  const index = selected ?? item.intervals.findIndex((row) => row.transactionCount > 0);
  const point = item.intervals[index];
  return (
    <div className="statistics-chart">
      {item.transactionCount > 0 && item.intervals.length > 0 && (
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
      <dl className="transaction-facts statistics-facts">
        <div>
          <dt>Потрачено всего</dt>
          <dd>
            <strong>{transactionAmount(item.amount, item.coinId)}</strong>
          </dd>
        </div>
        <div>
          <dt>Списаний всего</dt>
          <dd>
            <strong>{item.transactionCount}</strong>
          </dd>
        </div>
      </dl>
      {point && (
        <dl className="transaction-facts statistics-facts" aria-live="polite">
          <div>
            <dt>Потрачено · {formatDate(new Date(point.date), options)}</dt>
            <dd>{transactionAmount(point.amount, item.coinId)}</dd>
          </div>
          <div>
            <dt>Списаний</dt>
            <dd>{point.transactionCount}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}

export function PaymentStatistics({ userId, team }: { userId: number; team?: IGroupGetDtoResponse }) {
  const [period, setPeriod] = useState(TimePeriod.MONTH);
  const [date, setDate] = useState(() => new Date());
  const [initiator, setInitiator] = useState<number>();
  const { from, to } = statisticsPeriod(period, 0, date);
  const groupId = team?.id;
  const name = (id: number) =>
    memberName(team?.members?.find((member) => member.userId === id) ?? { userId: id });
  const query = useQuery({
    queryKey: [
      ...(groupId === undefined ? ['transactions', userId] : ['group-transactions', userId, groupId]),
      'statistics',
      from.toISOString(),
      to.toISOString(),
      period,
      initiator,
    ],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), period });
      if (groupId !== undefined && initiator !== undefined) params.set('userId', String(initiator));
      const path = groupId === undefined ? '/paymentTransaction' : `/group/${groupId}/paymentTransaction`;
      return request<PaymentTransactionStatistics[]>(`${path}/statistics?${params}`, { signal });
    },
  });
  return (
    <section className="account-card account-list-card balance-history statistics-panel">
      <header className="transaction-filters account-list-header">
        <SectionHeading>Аналитика</SectionHeading>
        <StatisticsPeriodPicker
          period={period}
          date={date}
          from={from}
          to={to}
          onPeriodChange={setPeriod}
          onDateChange={setDate}
        />
      </header>
      {initiator !== undefined && (
        <div className="statistics-selection">
          <span>{name(initiator)}</span>
          <button type="button" className="details-action" onClick={() => setInitiator(undefined)}>
            Все участники
          </button>
        </div>
      )}
      {query.isPending ? (
        <LoadingRows label="Загружаем аналитику…" />
      ) : query.isError ? (
        <div role="alert" className="inline-error">
          Не удалось загрузить аналитику.{' '}
          <button className="button" onClick={() => void query.refetch()}>
            Повторить
          </button>
        </div>
      ) : (
        query.data.map((item) => (
          <article key={item.coinId} className="statistics-currency">
            <SpendingChart
              key={from.toISOString() + ':' + period + ':' + initiator}
              item={item}
              period={period}
            />
            {item.transactionCount === 0 ? (
              <div className="transaction-empty">
                <p>За этот период списаний нет.</p>
              </div>
            ) : (
              <>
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
                {item.users && (
                  <>
                    <SectionHeading>По участникам</SectionHeading>
                    <ul className="statistics-list">
                      {item.users.map((user) => (
                        <li key={user.userId}>
                          <button
                            type="button"
                            className="details-action"
                            onClick={() => setInitiator(user.userId)}
                          >
                            {name(user.userId)}
                          </button>
                          <span>
                            <b>{transactionAmount(user.amount, item.coinId)}</b> ·{' '}
                            <b title="Количество списаний" aria-label={`Списаний: ${user.transactionCount}`}>
                              {user.transactionCount}
                            </b>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
          </article>
        ))
      )}
    </section>
  );
}
