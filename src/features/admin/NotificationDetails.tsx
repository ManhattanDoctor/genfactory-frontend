import { useAuth } from '../auth/AuthProvider';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { LoadError } from '../../components/LoadError';
import { Modal, ModalFooter } from '../../components/Modal';
import { SectionHeading } from '../../components/SectionHeading';
import { templateListPath } from '../../app/templateRoute';
import { request } from '../../lib/api';
import { getGenfactoryApiUrl } from '../../lib/runtimeConfig';
import {
  deliveryStatuses,
  notificationLabel,
  notificationLevels,
  type NotificationItem,
} from './notifications';

interface Details extends NotificationItem {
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

export function NotificationDetails({
  id,
  session,
  onClose,
}: {
  id: string;
  session: string;
  onClose: () => void;
}) {
  const valid = /^[1-9]\d{0,9}$/.test(id) && Number(id) <= 2147483647;
  const query = useQuery({
    queryKey: ['admin-notification', session, id],
    enabled: valid,
    retry: false,
    queryFn: ({ signal }) =>
      request<Details>('/admin/notification/get?id=' + id, { signal }, session, 'json', getGenfactoryApiUrl),
  });
  const item = query.data;
  const presentation = item && notificationLabel(item);
  const [, ...lines] = item?.message.split('\n') ?? [];
  const { canEditTemplates } = useAuth();
  const templates = canEditTemplates
    ? [
        ...new Set(
          item?.outcomes?.flatMap(({ source }) => (source && /^[1-9]\d*$/.test(source) ? [source] : [])),
        ),
      ]
    : [];
  const refreshable = item?.orderId || item?.status === 'PENDING' || item?.status === 'SENDING';
  return (
    <Modal
      title={valid ? 'Уведомление №' + id : 'Уведомление'}
      className="operation-dialog notification-details"
      onClose={onClose}
    >
      <div className="operation-body">
        {!valid ? (
          <SectionHeading>Неверная ссылка на уведомление</SectionHeading>
        ) : query.isPending ? (
          <LoadingIndicator centered label="Загружаем уведомление" />
        ) : query.isError || !item ? (
          <LoadError title="Не удалось открыть уведомление" onRetry={() => void query.refetch()} />
        ) : (
          <>
            <div>
              <SectionHeading primary>{presentation?.title}</SectionHeading>
              <p className="muted">{date(item.createdDate)}</p>
            </div>
            <dl className="transaction-facts">
              <div>
                <dt>{presentation?.resolved ? 'Важность исходного события' : 'Важность'}</dt>
                <dd>{notificationLevels[item.level]}</dd>
              </div>
              <div>
                <dt>Доставка в Telegram</dt>
                <dd>{deliveryStatuses[item.status]}</dd>
              </div>
              <div>
                <dt>Попыток отправки</dt>
                <dd>{item.attempts}</dd>
              </div>
              {item.sentDate && (
                <div>
                  <dt>Время отправки</dt>
                  <dd>{date(item.sentDate)}</dd>
                </div>
              )}
            </dl>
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
      </div>
      {(refreshable || templates.length > 0) && (
        <ModalFooter className="account-form-actions">
          {refreshable && (
            <button
              className="button"
              type="button"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              Обновить
            </button>
          )}
          {templates.map((source) => (
            <Link key={source} className="button" to={templateListPath + '/' + source}>
              {templates.length === 1 ? 'Шаблон' : 'Шаблон №' + source}
            </Link>
          ))}
        </ModalFooter>
      )}
    </Modal>
  );
}
