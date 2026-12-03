import type { IGroupGetDtoResponse } from '../../../.gnosis-client/api/group';
import { memberName } from './memberName';
import { SectionHeading } from '../../components/SectionHeading';
import { DetailsToggle } from '../../components/DetailsToggle';
import { LoadingRows } from '../../components/Skeleton';
import type { ReactElement } from 'react';
import { TransactionPreview } from './TransactionPreview';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { modelTitle } from '../catalog/presentation';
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
  transactionAmount,
  transactionTitle,
  transactionModels,
} from './transactions';
type HistoryTeam = Pick<IGroupGetDtoResponse, 'id' | 'coinId' | 'members'>;

export function BalanceHistory({ team }: { team?: HistoryTeam }): ReactElement | null {
  const { user } = useAuth();
  return user ? <History key={`${user.id}:${team?.id ?? 'personal'}`} userId={user.id} team={team} /> : null;
}

function History({ userId, team }: { userId: number; team?: HistoryTeam }): ReactElement {
  const groupId = team?.id;
  const currency = team?.coinId ?? 'RUB';
  const [expanded, setExpanded] = useState<number[]>([]);
  const [page, setPage] = useState(0);
  const [kind, setKind] = useState('all');
  const account = groupId === undefined ? 'PR-00' : 'GR-00';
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
      const data = await api.transactions(
        userId,
        page,
        { direction: kind, currency, since },
        signal,
        groupId,
      );
      if (
        data.items.some(
          (t) =>
            (groupId === undefined ? t.userId !== userId : t.groupId !== groupId) ||
            direction(t, account) === 'other',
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
        <SectionHeading>Все операции</SectionHeading>
        <div className="transaction-filter-controls">
          <SelectControl
            aria-label="Операции"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setPage(0);
            }}
          >
            <option value="all">Все операции</option>
            <option value="expense">Списания</option>
            <option value="income">Зачисления</option>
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
        <div role="alert" className="inline-error">
          <p>Не удалось загрузить историю. {query.error.message}</p>
          <button className="button" onClick={() => void query.refetch()}>
            Повторить загрузку истории
          </button>
        </div>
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
              const link = t.userId === userId && conversationLink(t);
              const hasDetails = t.type !== 'CORRECTION';
              const parts = breakdown(t);
              const expense = direction(t, account) === 'expense';
              return (
                <li key={t.id} className="transaction-row">
                  <div className="transaction-main">
                    <TransactionPreview key={t.id} transaction={t} account={account} />
                    <div className="transaction-info">
                      <div>
                        <h3>{transactionTitle(t)}</h3>
                        <p className="small muted">
                          <time>{new Date(t.createdDate).toLocaleString('ru-RU')}</time> · №{t.id}
                        </p>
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
                        {groupId === undefined && t.groupId && (
                          <p className="small muted">Группа №{t.groupId}</p>
                        )}
                      </div>
                      {(link || hasDetails) && (
                        <div className="transaction-actions">
                          {link && (
                            <Link className="details-action" to={link}>
                              Беседа
                            </Link>
                          )}
                          {hasDetails && (
                            <DetailsToggle
                              expanded={expanded.includes(t.id)}
                              controls={`transaction-detail-${t.id}`}
                              onClick={() =>
                                setExpanded((v) =>
                                  v.includes(t.id) ? v.filter((id) => id !== t.id) : [...v, t.id],
                                )
                              }
                            >
                              Детали
                            </DetailsToggle>
                          )}
                        </div>
                      )}
                    </div>
                    <div className={`transaction-amount ${expense ? 'expense' : 'income'}`}>
                      <strong>
                        {expense ? '−' : '+'}
                        {transactionAmount(t.amount, t.coinId)}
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
                        {parts && (
                          <>
                            <div className="cost-line">
                              <span>Точная сумма {t.activatedDate ? 'операции' : 'к проведению'}</span>
                              <strong>{transactionAmount(t.amount, t.coinId, true)}</strong>
                            </div>
                            <div className="cost-breakdown">
                              {parts.map((part, index) => (
                                <div className="cost-line" key={index}>
                                  <span>{part.label}</span>
                                  <span>{transactionAmount(part.amount, t.coinId, true)}</span>
                                </div>
                              ))}
                            </div>
                            <p className="small muted">Входит в общую сумму.</p>
                          </>
                        )}
                        <dl className="transaction-facts">
                          {t.details?.options?.model && (
                            <div>
                              <dt>
                                {t.details.model?.includes('CONVERSATION') ? 'Модель ассистента' : 'Модель'}
                              </dt>
                              <dd>
                                {modelTitle({
                                  reference: {
                                    provider: t.details.model || '',
                                    model: t.details.options.model,
                                  },
                                  name: t.details.options.model,
                                })}
                              </dd>
                            </div>
                          )}
                          {transactionModels(t).map((item, index) => (
                            <div key={index}>
                              <dt>{item.label}</dt>
                              <dd>{modelTitle({ reference: item.reference, name: item.reference.model })}</dd>
                            </div>
                          ))}
                          {t.details?.consumption?.model && (
                            <>
                              <div>
                                <dt>Входящие токены</dt>
                                <dd>{t.details.consumption.model.input?.toLocaleString('ru-RU') ?? '-'}</dd>
                              </div>
                              <div>
                                <dt>Исходящие токены</dt>
                                <dd>{t.details.consumption.model.output?.toLocaleString('ru-RU') ?? '-'}</dd>
                              </div>
                            </>
                          )}
                          {t.details?.source && t.details.source.type !== 'CONVERSATION' && (
                            <div>
                              <dt>Источник</dt>
                              <dd>
                                {t.details.source.type === 'FILE'
                                  ? 'Файл'
                                  : t.details.source.type === 'AGENT_GRAPH_RUN'
                                    ? 'Запуск агента'
                                    : t.details.source.type}{' '}
                                №{t.details.source.id}
                              </dd>
                            </div>
                          )}
                          {t.activatedDate && (
                            <div>
                              <dt>Проведена</dt>
                              <dd>{new Date(t.activatedDate).toLocaleString('ru-RU')}</dd>
                            </div>
                          )}
                        </dl>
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
                {page + 1} / {query.data.pages}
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
