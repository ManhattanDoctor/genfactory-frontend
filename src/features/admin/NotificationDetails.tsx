import { useAuth } from '../auth/AuthProvider';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { LoadError } from '../../components/LoadError';
import { SectionHeading } from '../../components/SectionHeading';
import { templateListPath } from '../../app/templateRoute';
import { request } from '../../lib/api';
import { getGenfactoryApiUrl } from '../../lib/runtimeConfig';

interface Details {
  message: string;
  createdDate: string;
  orderId?: string;
  confirmedDate?: string;
  creditedDate?: string;
  canceled?: boolean;
  outcomes?: {
    source: string | null;
    version: number | null;
    duration: number;
    aspect: number;
    succeeded: number;
    failed: number;
    incomplete: number;
  }[];
}

function date(value: string) {
  return new Date(value).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' }) + ' МСК';
}

export function NotificationDetails({ id, session }: { id: string; session: string }) {
  const valid = /^[1-9]\d{0,9}$/.test(id) && Number(id) <= 2147483647;
  const query = useQuery({
    queryKey: ['admin-notification', session, id],
    enabled: valid,
    retry: false,
    queryFn: ({ signal }) =>
      request<Details>('/admin/notification/' + id, { signal }, session, 'json', getGenfactoryApiUrl),
  });
  const item = query.data;
  const [title, ...lines] = item?.message.split('\n') ?? [];
  const { canEditTemplates } = useAuth();
  return (
    <div className="page-content page-enter account-page">
      <section className="account-card notification-details">
        <Link className="button" to="/admin/statistics">
          К аналитике
        </Link>
        {!valid ? (
          <SectionHeading>Неверная ссылка на уведомление</SectionHeading>
        ) : query.isPending ? (
          <LoadingIndicator label="Загружаем уведомление" />
        ) : query.isError || !item ? (
          <LoadError title="Не удалось открыть уведомление" onRetry={() => void query.refetch()} />
        ) : (
          <>
            <div>
              <SectionHeading primary>{title}</SectionHeading>
              <p className="muted">
                Уведомление №{id} · {date(item.createdDate)}
              </p>
            </div>
            {lines.length > 0 && <div className="notification-lines">{lines.join('\n')}</div>}
            {item.orderId && (
              <>
                <SectionHeading>Заказ {item.orderId}</SectionHeading>
                <dl className="transaction-facts">
                  <div>
                    <dt>Оплата</dt>
                    <dd>{item.confirmedDate ? date(item.confirmedDate) : 'Нет подтверждения'}</dd>
                  </div>
                  <div>
                    <dt>Зачисление</dt>
                    <dd>
                      {item.canceled
                        ? 'Отменено'
                        : item.creditedDate
                          ? date(item.creditedDate)
                          : 'Нет подтверждения'}
                    </dd>
                  </div>
                </dl>
                <button
                  className="button"
                  type="button"
                  disabled={query.isFetching}
                  onClick={() => void query.refetch()}
                >
                  Обновить статус
                </button>
              </>
            )}
            {item.outcomes?.map((row, i) => (
              <dl key={i} className="transaction-facts">
                <div>
                  <dt>Шаблон при запуске</dt>
                  <dd>
                    {row.source
                      ? '№' + row.source + (row.version ? ' · версия ' + row.version : '')
                      : 'Без ID'}
                  </dd>
                  {canEditTemplates && row.source && /^[1-9]\d*$/.test(row.source) && (
                    <dd>
                      <Link className="button" to={templateListPath + '/' + row.source}>
                        Открыть шаблон №{row.source}
                      </Link>
                    </dd>
                  )}
                </div>
                {row.failed > 0 && (
                  <div>
                    <dt>Ошибки генерации</dt>
                    <dd>{row.failed}</dd>
                  </div>
                )}
                {row.incomplete > 0 && (
                  <div>
                    <dt>Файлы без полных измерений</dt>
                    <dd>{row.incomplete}</dd>
                  </div>
                )}
                {row.succeeded > 0 && (row.duration > 0 || row.aspect > 0) && (
                  <>
                    <div>
                      <dt>Расхождения по длительности</dt>
                      <dd>
                        {row.duration} из {row.succeeded}
                      </dd>
                    </div>
                    <div>
                      <dt>Расхождения по пропорциям</dt>
                      <dd>
                        {row.aspect} из {row.succeeded}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
            ))}
          </>
        )}
      </section>
    </div>
  );
}
