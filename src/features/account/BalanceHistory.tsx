import { modelTitle } from '../catalog/presentation';
import { LoadError } from '../../components/LoadError';
import { formatNumber } from '../../lib/formatNumber';
import type { IGroupGetDtoResponse } from '../../../.gnosis-client/api/group';
import { memberName } from './memberName';
import { SectionHeading } from '../../components/SectionHeading';
import { DetailsToggle } from '../../components/DetailsToggle';
import { LoadingRows } from '../../components/Skeleton';
import type { ReactElement } from 'react';
import { TransactionPreview } from './TransactionPreview';
import { PreviewPlaceholder } from '../../components/FilePlaceholder';
import type { TaskFailure } from '../../lib/types';
import { ChevronLeft, ChevronRight, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../auth/AuthProvider';
import { SelectControl } from '../../components/SelectControl';
import {
  breakdown,
  conversationLink,
  direction,
  isGroupCharge,
  transactionBalance,
  transactionAmount,
  transactionTitle,
  transactionFacts,
} from './transactions';
type HistoryTeam = Pick<IGroupGetDtoResponse, 'id' | 'coinId' | 'members'>;

export function BalanceHistory({ team }: { team?: HistoryTeam }): ReactElement | null {
  const { user } = useAuth();
  return user ? <History key={`${user.id}:${team?.id ?? 'personal'}`} userId={user.id} team={team} /> : null;
}

const failureTitles: Record<TaskFailure['reason'], string> = {
  CONTENT_MODERATION: 'Отклонено модерацией',
  VIDEO_CONTENT_MODERATION: 'Отклонено модерацией',
  CONTENT_SIMILARITY: 'Совпадение с существующим контентом',
  ADULT_CONTENT_RESTRICTED: 'Ограничение контента для взрослых',
  EMPTY_RESULT: 'Модель не вернула результат',
  SAVE_FAILED: 'Не удалось сохранить результат',
  PROVIDER_ERROR: 'Ошибка генерации',
  CANCELLED: 'Генерация остановлена',
};

function FailureOperation({ item }: { item: TaskFailure }): ReactElement {
  const title = failureTitles[item.reason];
  const model = modelTitle({ reference: { provider: '', model: item.model }, name: item.model });
  const type = item.type === 'VIDEO' ? 'Видео' : 'Изображение';
  return (
    <li className="transaction-row">
      <div className="transaction-main">
        <div className="transaction-preview">
          <PreviewPlaceholder icon={ShieldAlert} label={type} />
        </div>
        <div className="transaction-info">
          <div>
            <h3>{title}</h3>
            <p className="small muted">
              {type} · {model}
            </p>
            <p className="small muted">
              <time dateTime={item.createdDate}>{new Date(item.createdDate).toLocaleString('ru-RU')}</time>
            </p>
          </div>
        </div>
        <div className="transaction-amount">
          <strong>{item.reason === 'CANCELLED' ? 'Отменено' : 'Без списания'}</strong>
        </div>
      </div>
    </li>
  );
}

function History({ userId, team }: { userId: number; team?: HistoryTeam }): ReactElement {
  const groupId = team?.id;
  const currency = team?.coinId ?? 'RUB';
  const [expanded, setExpanded] = useState<number[]>([]);
  const [page, setPage] = useState(0);
  const [kind, setKind] = useState('all');
  const account = groupId === undefined ? 'PR-00' : 'GR-00';
  const operationDirection = (t: Parameters<typeof direction>[0]) =>
    direction(t, team || isGroupCharge(t) ? 'GR-00' : 'PR-00');
  const [since, setSince] = useState('');
  const [period, setPeriod] = useState('all');
  const query = useQuery({
    queryKey: [
      ...(groupId === undefined ? ['transactions', userId] : ['group-transactions', userId, groupId]),
      page,
      kind,
      currency,
      since,
    ],
    queryFn: async ({ signal }) => {
      if (groupId === undefined && kind === 'failures') {
        const data = await api.taskFailures(page, since, signal);
        if (data.items.some((item) => item.userId !== userId || !Object.hasOwn(failureTitles, item.reason)))
          throw new Error('Не удалось проверить принадлежность операций.');
        return data;
      }
      const data = await api.transactions(page, { direction: kind, currency, since }, signal, groupId);
      if (
        data.items.some(
          (t) =>
            (groupId === undefined ? t.userId !== userId : t.groupId !== groupId) ||
            operationDirection(t) === 'other',
        )
      )
        throw new Error('Сервер вернул операции другого счёта. История не отображена.');
      return data;
    },
  });
  useEffect(() => {
    if (groupId !== undefined) return;
    const refresh = () => void query.refetch();
    window.addEventListener('genfactory:generation-finished', refresh);
    return () => window.removeEventListener('genfactory:generation-finished', refresh);
  }, [userId, groupId, page, kind, currency, since]);
  return (
    <section id="balance-history" className="balance-history account-card account-list-card">
      <div className="transaction-filters account-list-header">
        <SectionHeading>Операции</SectionHeading>
        <div className="transaction-filter-controls">
          <SelectControl
            aria-label="Операции"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setPage(0);
            }}
          >
            <option value="all">{team ? 'Все операции' : 'По счёту'}</option>
            <option value="expense">Списания</option>
            <option value="income">Зачисления</option>
            {!team && <option value="failures">Отказы</option>}
          </SelectControl>

          <SelectControl
            aria-label="Период"
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value);
              setSince(
                e.target.value === 'all'
                  ? ''
                  : new Date(Date.now() - Number(e.target.value) * 86400000).toISOString(),
              );
              setPage(0);
            }}
          >
            <option value="all">За всё время</option>
            <option value="7">Последние 7 дней</option>
            <option value="30">Последние 30 дней</option>
          </SelectControl>
        </div>
      </div>
      {query.isPending ? (
        <LoadingRows label="Загружаем операции…" />
      ) : query.error ? (
        <LoadError
          title="Не удалось загрузить историю"
          detail={query.error.message}
          action="Повторить загрузку истории"
          onRetry={() => void query.refetch()}
        />
      ) : !query.data?.items.length ? (
        <div className="transaction-empty">
          <h3>Нет операций</h3>
          <p>Под выбранными фильтрами записей нет. Смените тип или период.</p>
          <button
            type="button"
            className="button"
            onClick={() => {
              setKind('all');
              setPeriod('all');
              setSince('');
              setPage(0);
            }}
          >
            Сбросить фильтры
          </button>
        </div>
      ) : (
        <>
          <ol className="transaction-list">
            {query.data.items.map((t) => {
              if ('reason' in t) return <FailureOperation key={`failure:${t.id}`} item={t} />;
              const link = t.userId === userId && conversationLink(t);
              const balance = groupId === undefined ? transactionBalance(t) : undefined;
              const parts = breakdown(t);
              const split = parts && parts.length > 1 ? parts : undefined;
              const amount = transactionAmount(t.amount, t.coinId);
              const exactAmount = transactionAmount(t.amount, t.coinId, true);
              const showExactAmount = exactAmount !== amount || !!split;
              const facts = transactionFacts(t);
              const hasDetails = showExactAmount || facts.length > 0;
              const created = new Date(t.createdDate).toLocaleString('ru-RU');
              const activated = t.activatedDate && new Date(t.activatedDate).toLocaleString('ru-RU');
              const expense = operationDirection(t) === 'expense';
              return (
                <li key={t.id} className="transaction-row">
                  <div className="transaction-main">
                    {hasDetails && (
                      <DetailsToggle
                        id={t.id}
                        expanded={expanded.includes(t.id)}
                        controls={`transaction-detail-${t.id}`}
                        onClick={() =>
                          setExpanded((v) =>
                            v.includes(t.id) ? v.filter((id) => id !== t.id) : [...v, t.id],
                          )
                        }
                      />
                    )}
                    <TransactionPreview key={t.id} transaction={t} account={account} />
                    <div className="transaction-info">
                      <div>
                        <h3>{transactionTitle(t)}</h3>
                        <p className="small muted">
                          <time>{created}</time> · №{t.id}
                        </p>
                        {activated && activated !== created && (
                          <p className="small muted">
                            Проведена: <time>{activated}</time>
                          </p>
                        )}
                        {team && (
                          <p className="small muted">
                            Инициатор:{' '}
                            {memberName(
                              team.members?.find((member) => member.userId === t.userId) ?? {
                                userId: t.userId,
                              },
                            )}
                          </p>
                        )}
                        {balance && <p className="small muted">{balance}</p>}
                      </div>
                      {link && (
                        <div className="transaction-actions">
                          <Link className="details-action" to={link}>
                            Беседа
                          </Link>
                        </div>
                      )}
                    </div>
                    <div className={`transaction-amount ${expense ? 'expense' : 'income'}`}>
                      <strong>
                        {expense ? '−' : '+'}
                        {amount}
                      </strong>
                      <span>
                        {t.activatedDate ? (expense ? 'Списано' : 'Зачислено') : 'Ожидает проведения'}
                      </span>
                    </div>
                  </div>
                  {hasDetails && (
                    <div
                      id={`transaction-detail-${t.id}`}
                      className="transaction-details"
                      hidden={!expanded.includes(t.id)}
                    >
                      <div className="details-content">
                        {showExactAmount && (
                          <div className="cost-line">
                            <span>Точная сумма {t.activatedDate ? 'операции' : 'к проведению'}</span>
                            <strong>{exactAmount}</strong>
                          </div>
                        )}
                        {split && (
                          <>
                            <div className="cost-breakdown">
                              {split.map((part, index) => (
                                <div className="cost-line" key={index}>
                                  <span>{part.label}</span>
                                  <span>{transactionAmount(part.amount, t.coinId, true)}</span>
                                </div>
                              ))}
                            </div>
                            <p className="small muted">Входит в общую сумму.</p>
                          </>
                        )}
                        {facts.length > 0 && (
                          <dl className="transaction-facts">
                            {facts.map(({ label, value }, index) => (
                              <div key={index}>
                                <dt>{label}</dt>
                                <dd>{value}</dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          {query.data.pages > 1 && (
            <div className="pagination">
              <button
                type="button"
                className="button"
                aria-label="Предыдущая страница"
                disabled={page === 0}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <span>
                {formatNumber(page + 1)} / {formatNumber(query.data.pages)}
              </span>
              <button
                type="button"
                className="button"
                aria-label="Следующая страница"
                disabled={page + 1 >= query.data.pages}
                onClick={() => setPage((p) => p + 1)}
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
