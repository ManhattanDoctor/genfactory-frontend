import { useQuery } from '@tanstack/react-query';
import { ChevronRight, RefreshCw } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { SectionHeading } from '../../components/SectionHeading';
import { SelectControl } from '../../components/SelectControl';
import { Pagination } from '../../components/Pagination';
import { LoadingRows } from '../../components/Skeleton';
import { LoadError } from '../../components/LoadError';
import { ListEmpty } from '../../components/ListEmpty';
import { request } from '../../lib/api';
import type { IPagination } from '../../lib/types';
import { getGenfactoryApiUrl } from '../../lib/runtimeConfig';
import {
  deliveryStatuses,
  notificationLabel,
  notificationLevels,
  type NotificationItem,
} from './notifications';
import { NotificationDetails } from './NotificationDetails';
import { operationDate } from './OperationDialog';

export function AdminNotifications({ session }: { session: string }) {
  const [params, setParams] = useSearchParams();
  const id = params.get('notification');
  const status = params.get('status') ?? '';
  const level = params.get('level') ?? '';
  const search = params.get('search') ?? '';
  const page = Number(params.get('page') ?? 0);
  const filters = new URLSearchParams({ pageIndex: String(page), pageSize: '20' });
  if (status) filters.set('status', status);
  if (level) filters.set('level', level);
  if (search) filters.set('search', search);
  const query = useQuery({
    queryKey: ['admin-notifications', session, filters.toString()],
    queryFn: ({ signal }) =>
      request<IPagination<NotificationItem>>(
        '/admin/notification/list?' + filters,
        { signal },
        session,
        'json',
        getGenfactoryApiUrl,
      ),
  });
  function change(key: string, value: string) {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  }
  return (
    <>
      <section className="account-card account-list-card balance-history admin-operations admin-notifications">
        <header className="account-list-header">
          <SectionHeading>Уведомления</SectionHeading>
          <button
            type="button"
            className="icon-button"
            aria-label="Обновить уведомления"
            title="Обновить уведомления"
            disabled={query.isFetching}
            aria-busy={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw size={16} className={query.isFetching ? 'spin' : undefined} aria-hidden />
          </button>
        </header>
        <form
          className="action-filters"
          onSubmit={(event) => {
            event.preventDefault();
            change('search', String(new FormData(event.currentTarget).get('search') ?? '').trim());
          }}
          onReset={() => setParams({ tab: 'notifications' })}
        >
          <label className="setting-field">
            <span>Поиск</span>
            <input
              key={search}
              name="search"
              className="input"
              type="search"
              maxLength={120}
              defaultValue={search}
              placeholder="Текст или номер"
            />
          </label>
          <label className="setting-field">
            <span>Важность</span>
            <SelectControl value={level} onChange={(e) => change('level', e.target.value)}>
              <option value="">Все уровни</option>
              {Object.entries(notificationLevels).map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </SelectControl>
          </label>
          <label className="setting-field">
            <span>Доставка в Telegram</span>
            <SelectControl value={status} onChange={(e) => change('status', e.target.value)}>
              <option value="">Все статусы</option>
              {Object.entries(deliveryStatuses).map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </SelectControl>
          </label>
          <button className="button" type="submit">
            Найти
          </button>
          <button className="button" type="reset">
            Сбросить
          </button>
        </form>
        {query.isPending ? (
          <LoadingRows label="Загружаем уведомления…" />
        ) : query.isError ? (
          <LoadError title="Не удалось загрузить уведомления" onRetry={() => void query.refetch()} />
        ) : !query.data.items.length ? (
          <ListEmpty
            title={search || level || status || page ? 'Ничего не найдено' : 'Пока нет уведомлений'}
          />
        ) : (
          <>
            <ol className="transaction-list">
              {query.data.items.map((item) => {
                const { title, Icon, resolved, label } = notificationLabel(item);
                const detail = new URLSearchParams(params);
                detail.set('notification', String(item.id));
                return (
                  <li className="transaction-row" key={item.id}>
                    <div className="transaction-main">
                      <Link
                        className="transaction-hit"
                        aria-haspopup="dialog"
                        preventScrollReset
                        aria-label={'Уведомление №' + item.id + ' — ' + title}
                        to={{ search: detail.toString() }}
                      />
                      <div className="transaction-preview">
                        <Icon
                          size={20}
                          aria-hidden
                          color={
                            resolved
                              ? 'var(--gf-accent)'
                              : item.level === 5
                                ? 'var(--gf-error-text)'
                                : undefined
                          }
                        />
                      </div>
                      <div className="transaction-info">
                        <div>
                          <h3>{title}</h3>
                          <p className="small muted">
                            №{item.id} · <time dateTime={item.createdDate}>{operationDate(item)}</time>
                          </p>
                          <p className="small muted">
                            {label} · {deliveryStatuses[item.status]}
                          </p>
                        </div>
                      </div>
                      <ChevronRight size={16} aria-hidden />
                    </div>
                  </li>
                );
              })}
            </ol>
            <Pagination
              page={page}
              pages={query.data.pages}
              setPage={(value) => change('page', String(value))}
            />
          </>
        )}
      </section>
      {id !== null && (
        <NotificationDetails
          id={id}
          session={session}
          onClose={() => {
            const next = new URLSearchParams(params);
            next.delete('notification');
            next.set('tab', 'notifications');
            setParams(next, { replace: true, preventScrollReset: true });
          }}
        />
      )}
    </>
  );
}
