import { useQuery } from '@tanstack/react-query';
import { LoadError } from '../../components/LoadError';
import { SectionHeading } from '../../components/SectionHeading';
import { Skeleton } from '../../components/Skeleton';
import { request } from '../../lib/api';
import { formatNumber } from '../../lib/formatNumber';
import { transactionAmount } from '../account/transactions';

const providerNames: Record<string, string> = {
  OPEN_ROUTER_VIDEO: 'OpenRouter',
  BYTE_PLUS_VIDEO: 'BytePlus',
};
const modes = { text: 'Текст', image: 'С изображением', video: 'С видео' };

const reasons = {
  SOURCE_DURATION: 'Неизвестна длительность исходного файла',
  EXTERNAL_VIDEO: 'Неизвестна длительность видео по ссылке',
  REFERENCE_TYPE: 'Не определён тип референса',
  TARIFF: 'Нет тарифа поставщика',
  OPTIONS: 'Нет расчёта для этих параметров или ставки',
  ERROR: 'Ошибка расчёта',
};

interface EstimateRow {
  provider: string;
  reasons?: Partial<Record<keyof typeof reasons, number>>;
  model: string;
  mode: keyof typeof modes;
  starts: number;
  estimated: number;
  compared: number;
  meanError: string | null;
}

export function VideoEstimateStatistics({ session, params }: { session: string; params: string }) {
  const query = useQuery({
    queryKey: ['video-estimates', session, params],
    queryFn: ({ signal }) =>
      request<EstimateRow[]>(
        `/management/paymentTransaction/statistics/video-estimates?${params}`,
        { signal },
        session,
      ),
  });
  return (
    <article className="statistics-currency">
      <SectionHeading>Точность оценки видео</SectionHeading>
      {query.isPending ? (
        <Skeleton className="statistics-chart-placeholder" />
      ) : query.isError ? (
        <LoadError title="Не удалось загрузить оценки" onRetry={() => void query.refetch()} />
      ) : !query.data.length ? (
        <p className="transaction-empty">За этот период нет запусков с записью прогноза.</p>
      ) : (
        query.data.map((row) => (
          <section key={JSON.stringify([row.provider, row.model, row.mode])}>
            <strong>
              {providerNames[row.provider] ?? row.provider} · {row.model} · {modes[row.mode]}
            </strong>
            <dl className="transaction-facts statistics-facts">
              <div>
                <dt>Запусков с оценкой</dt>
                <dd>
                  {formatNumber(row.estimated)} из {formatNumber(row.starts)}
                </dd>
              </div>
              <div>
                <dt>Доля с оценкой</dt>
                <dd>{formatNumber(Math.round((row.estimated / row.starts) * 1000) / 10)} %</dd>
              </div>
              <div>
                <dt>Сверено списаний</dt>
                <dd>{formatNumber(row.compared)}</dd>
              </div>
              {row.meanError !== null && (
                <div>
                  <dt>Средняя абсолютная ошибка</dt>
                  <dd>{transactionAmount(row.meanError, 'RUB')}</dd>
                </div>
              )}
            </dl>
            {Object.entries(reasons).some(([key]) => row.reasons?.[key as keyof typeof reasons]) && (
              <ul className="statistics-list" aria-label="Причины отсутствия оценки">
                {(Object.keys(reasons) as Array<keyof typeof reasons>)
                  .filter((key) => row.reasons?.[key])
                  .map((key) => (
                    <li key={key}>
                      <span>{reasons[key]}</span>
                      <b>{formatNumber(row.reasons![key]!)}</b>
                    </li>
                  ))}
              </ul>
            )}
          </section>
        ))
      )}
    </article>
  );
}
