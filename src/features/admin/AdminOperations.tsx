import { ListEmpty } from '../../components/ListEmpty';
import { ResourceType, ResourceScope } from '../../../.gnosis-client/Permission';
import { DetailsToggle } from '../../components/DetailsToggle';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { TimePeriod } from '../../../.gnosis-client/coin/TimePeriod';
import type { PaymentTransactionType } from '../../../.gnosis-client/payment/PaymentTransaction';
import { request } from '../../lib/api';
import { FailureOperation } from '../account/FailureOperation';
import type { IPagination, IPaymentTransaction, ManagementTaskFailure } from '../../lib/types';
import { SectionHeading } from '../../components/SectionHeading';
import { DateControl, SelectControl } from '../../components/SelectControl';
import { Pagination } from '../../components/Pagination';
import { LoadingRows } from '../../components/Skeleton';
import { LoadError } from '../../components/LoadError';
import { useAuth } from '../auth/AuthProvider';
import { statisticsPeriod } from '../account/statisticsPeriod';
import { TransactionPreview } from '../account/TransactionPreview';
import { transactionAmount, transactionTitle, direction } from '../account/transactions';
import { AccountTargetFields, type AccountTarget } from './AccountTarget';
import { OperationDialog, operationOwner, operationDate, failureOwner } from './OperationDialog';

const types = {
  TASK_PURCHASE: 'Задача',
  TOOL_PURCHASE: 'Инструмент',
  AGENT_PURCHASE: 'Агент',
  PURCHASE: 'Пополнение',
  REFUND: 'Возврат',
  CORRECTION: 'Корректировка баланса',
  REGISTRATION_BONUS: 'Приветственный бонус',
  GROUP_TOP_UP: 'Пополнение команды',
  GROUP_TOP_UP_PERSONAL: 'Перевод в команду',
  GROUP_WITHDRAWAL: 'Вывод из команды',
  GROUP_TASK_PURCHASE: 'Задача команды',
  GROUP_TOOL_PURCHASE: 'Инструмент команды',
  GROUP_AGENT_PURCHASE: 'Агент команды',
} satisfies Record<PaymentTransactionType, string>;

function dateBound(day: string, bound: 'from' | 'to') {
  const range = statisticsPeriod(TimePeriod.DAY, 0, new Date(day + 'T12:00:00Z'));
  return {
    type: 'DATE',
    condition: bound === 'from' ? 'MORE_OR_EQUAL' : 'LESS',
    value: range[bound].getTime(),
  };
}

export function AdminOperations({
  session,
  initialUser,
  initialGroup,
}: {
  session: string;
  initialUser?: AccountTarget['user'];
  initialGroup?: AccountTarget['group'];
}) {
  const { hasPermission, canViewStatistics } = useAuth();
  const canRefund =
    canViewStatistics && hasPermission(ResourceType.PAYMENT_TRANSACTION, ResourceScope.EXECUTE);
  const canRead = canViewStatistics && hasPermission(ResourceType.BILLING_RULE, ResourceScope.READ);
  const [params, setParams] = useSearchParams();
  const [type, setType] = useState('');
  const failures = type === 'failures';
  const [operationId, setOperationId] = useState('');
  const id = failures ? operationId : (params.get('transaction') ?? '');
  const [target, setTarget] = useState<AccountTarget>({ user: initialUser, group: initialGroup });
  const [page, setPage] = useState(0);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selected, setSelected] = useState<IPaymentTransaction | ManagementTaskFailure>();
  const userId = target.user?.id,
    groupId = target.group?.id;
  const error =
    !failures && id && (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))
      ? 'Введите положительный номер транзакции.'
      : from && to && from > to
        ? 'Дата окончания должна быть не раньше даты начала.'
        : '';
  const prompt =
    target.user?.input.trim() && !userId
      ? 'Выберите пользователя.'
      : target.group?.input.trim() && !groupId
        ? 'Выберите команду.'
        : '';
  // TypeORM maps both property and column names to created_date. Conditions use distinct parameter names for the two bounds.
  const conditions = {
    id: !failures && id ? Number(id) : undefined,
    type: type || undefined,
    userId,
    groupId,
    createdDate: from ? dateBound(from, 'from') : undefined,
    created_date: to ? dateBound(to, 'to') : undefined,
  };
  const query = useQuery<IPagination<IPaymentTransaction | ManagementTaskFailure>>({
    queryKey: ['admin-operations', session, canRead, canRefund, conditions, page, operationId],
    enabled: canViewStatistics && !error && !prompt,
    queryFn: ({ signal }) => {
      const search = new URLSearchParams({
        pageIndex: String(page),
        pageSize: '20',
      });
      if (failures) {
        if (operationId) search.set('operationId', operationId);
        if (userId) search.set('userId', String(userId));
        if (groupId) search.set('groupId', String(groupId));
        if (conditions.createdDate) search.set('from', new Date(conditions.createdDate.value).toISOString());
        if (conditions.created_date) search.set('to', new Date(conditions.created_date.value).toISOString());
        return request<IPagination<ManagementTaskFailure>>(
          '/management/task/failure?' + search,
          { signal },
          session,
        );
      }
      search.set('conditions', JSON.stringify(conditions));
      search.set('sort', JSON.stringify({ createdDate: false, id: false }));
      return request<IPagination<IPaymentTransaction>>('/paymentTransaction?' + search, { signal }, session);
    },
  });
  function changeId(value: string) {
    setPage(0);
    setParams(value ? { tab: 'operations', transaction: value } : { tab: 'operations' }, { replace: true });
  }
  function reset() {
    changeId('');
    setOperationId('');
    setTarget({});
    setType('');
    setFrom('');
    setTo('');
  }
  const filtered = !!(id || target.user?.input || target.group?.input || type || from || to);
  return (
    <>
      <section className="account-card account-list-card balance-history admin-operations">
        <header className="account-list-header">
          <SectionHeading>Операции</SectionHeading>
          <button className="button" onClick={reset} disabled={!filtered}>
            Сбросить фильтры
          </button>
        </header>
        <div className="action-filters">
          <label className="setting-field">
            <span>{failures ? 'Номер операции' : 'Номер транзакции'}</span>
            <input
              className="input"
              type="search"
              inputMode={failures ? 'text' : 'numeric'}
              maxLength={failures ? 160 : undefined}
              value={id}
              onChange={(e) => {
                const value = e.target.value.trim();
                if (failures) {
                  setOperationId(value);
                  setPage(0);
                } else changeId(value);
              }}
            />
          </label>
          <AccountTargetFields
            history
            session={session}
            value={target}
            onChange={(value) => {
              setTarget(value);
              setPage(0);
            }}
          />
          <label className="setting-field">
            <span>Тип операции</span>
            <SelectControl
              value={type}
              onChange={(e) => {
                if (e.target.value === 'failures') changeId('');
                if (failures) setOperationId('');
                setType(e.target.value);
                setPage(0);
              }}
            >
              <option value="">Все транзакции</option>
              <option value="failures">Отказы генерации</option>
              {Object.entries(types).map(([key, title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </SelectControl>
          </label>
          <label className="setting-field">
            <span>Дата начала</span>
            <DateControl
              className="input"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(0);
              }}
            />
          </label>
          <label className="setting-field">
            <span>Дата окончания</span>
            <DateControl
              className="input"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(0);
              }}
            />
          </label>
        </div>
        {error ? (
          <p role="alert" className="inline-error">
            {error}
          </p>
        ) : prompt ? (
          <p role="status" className="transaction-empty">
            {prompt}
          </p>
        ) : query.isPending ? (
          <LoadingRows label="Загружаем операции…" />
        ) : query.isError ? (
          <LoadError title="Не удалось загрузить операции" onRetry={() => void query.refetch()} />
        ) : !query.data.items.length ? (
          <ListEmpty title={filtered ? 'Ничего не найдено' : 'Пока нет операций'} />
        ) : (
          <>
            <ol className="transaction-list">
              {query.data.items.map((t) => {
                if ('reason' in t) {
                  return (
                    <FailureOperation
                      key={'failure:' + t.id}
                      item={t}
                      date={operationDate(t)}
                      owner={failureOwner(t)}
                      onOpen={() => setSelected(t)}
                    />
                  );
                }
                const account = t.groupId ? 'GR-00' : 'PR-00';
                const flow = direction(t, account);
                return (
                  <li className="transaction-row" key={t.id}>
                    <div className="transaction-main">
                      <DetailsToggle id={t.id} dialog onClick={() => setSelected(t)} />
                      <TransactionPreview transaction={t} account={account} />
                      <div className="transaction-info">
                        <div>
                          <h3>{transactionTitle(t)}</h3>
                          <p className="small muted">
                            №{t.id} · <time dateTime={t.createdDate}>{operationDate(t)}</time>
                          </p>
                          <p className="small muted">{operationOwner(t)}</p>
                        </div>
                      </div>
                      <div className={'transaction-amount ' + flow}>
                        <strong>
                          {flow === 'expense' ? '−' : flow === 'income' ? '+' : ''}
                          {transactionAmount(t.amount, t.coinId)}
                        </strong>
                        <span>
                          {!t.activatedDate
                            ? 'Ожидает проведения'
                            : flow === 'expense'
                              ? 'Списано'
                              : flow === 'income'
                                ? 'Зачислено'
                                : 'Проведено'}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
            <Pagination page={page} pages={query.data.pages} setPage={setPage} />
          </>
        )}
      </section>
      {selected && (
        <OperationDialog
          key={selected.id}
          session={session}
          canRefund={canRefund}
          item={selected}
          canRead={canRead}
          onClose={() => setSelected(undefined)}
        />
      )}
    </>
  );
}
