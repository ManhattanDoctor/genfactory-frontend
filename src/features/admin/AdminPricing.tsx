import { MathUtil } from '@ts-core/common';
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { IBillingRule } from '../../../.gnosis-client/api/coin/IBillingRuleDto';
import { Modal, ModalFooter } from '../../components/Modal';
import { SelectControl } from '../../components/SelectControl';
import { SectionHeading } from '../../components/SectionHeading';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { showNotification } from '../../components/Notification';
import { UserSearch } from '../../components/UserSearch';
import { formatDecimalAmount } from '../../lib/formatNumber';
import { useAuth } from '../auth/AuthProvider';
import { GenfactoryClient } from './GenfactoryClient';
import './admin.css';

const scopes = ['Общая наценка', 'Личный кошелёк', 'Команда', 'Участник команды'];

function title(userId?: number, groupId?: number) {
  if (groupId) return 'Команда №' + groupId + (userId ? ' · участник №' + userId : '');
  return userId ? 'Личный кошелёк №' + userId : scopes[0];
}

function signed(value: string) {
  return (MathUtil.greaterThan(value, '0') ? '+' : '') + formatDecimalAmount(value) + '%';
}

export default function AdminPricing({ session }: { session: string }) {
  const { hasPermission, canViewStatistics } = useAuth();
  const client = useMemo(() => new GenfactoryClient(session, location.origin), [session]);
  const cache = useQueryClient();
  const [scope, setScope] = useState(1);
  const [user, setUser] = useState('');
  const [group, setGroup] = useState('');
  const [percent, setPercent] = useState('');
  const [comment, setComment] = useState('');
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<IBillingRule>();
  const [dialog, setDialog] = useState<'save' | 'remove'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [operation, setOperation] = useState('');
  const [lookup, setLookup] = useState(0);
  const canRead = canViewStatistics && hasPermission('billing-rule', 'read');
  const rules = useQuery({
    queryKey: ['billing-rules', session],
    queryFn: async () => {
      const rows: IBillingRule[] = [];
      for (let pageIndex = 0; ; pageIndex++) {
        const result = await client.billingRuleList({ pageIndex, pageSize: 100 });
        rows.push(...result.items);
        if (!result.items.length || pageIndex + 1 >= result.pages) return rows;
      }
    },
  });
  const receipt = useQuery({
    queryKey: ['pricing-receipt', session, lookup],
    enabled: canRead && lookup > 0,
    retry: false,
    queryFn: async () => {
      const result = await client.paymentTransactionList({
        conditions: { id: lookup },
        pageIndex: 0,
        pageSize: 1,
      });
      return result.items.find((item) => item.id === lookup)?.details ?? null;
    },
  });
  const records = rules.data ?? [];
  const markup = records.find((r) => !r.userId && !r.groupId)?.percent ?? '0';
  const userId = scope % 2 ? Number(user) : undefined;
  const groupId = scope >= 2 ? Number(group) : undefined;
  const validId = (id?: number) => id === undefined || (Number.isSafeInteger(id) && id > 0);
  const normalized = percent.trim().replace(',', '.').replace('−', '-').replace(/^\+/, '');
  const valid =
    validId(userId) &&
    validId(groupId) &&
    /^-?\d+(\.\d{1,2})?$/.test(normalized) &&
    MathUtil.greaterThanOrEqualTo(normalized, scope ? '-100' : '0');
  const duplicate = records.some(
    (r) =>
      r.id !== selected?.id && (r.userId ?? undefined) === userId && (r.groupId ?? undefined) === groupId,
  );
  const inherited =
    scope === 3 ? (records.find((r) => r.groupId === groupId && !r.userId)?.percent ?? '0') : '0';
  const rate = dialog === 'remove' ? inherited : valid ? normalized : '0';
  const retail = MathUtil.add('100', scope ? markup : rate);
  const preview = scope
    ? MathUtil.multiply(retail, MathUtil.divide(MathUtil.add('100', rate), '100'))
    : retail;
  const canSave = hasPermission('billing-rule', selected ? 'edit' : 'add');

  function edit(rule?: IBillingRule) {
    setSelected(rule);
    setScope(rule ? (rule.userId ? 1 : 0) + (rule.groupId ? 2 : 0) : 1);
    setUser(String(rule?.userId ?? ''));
    setGroup(String(rule?.groupId ?? ''));
    setPercent(rule?.percent ?? '');
    setComment(rule?.description ?? '');
    setError('');
  }

  async function submit() {
    if (busy || !dialog) return;
    setBusy(true);
    setError('');
    try {
      const data = { percent: normalized, description: comment.trim() };
      if (dialog === 'remove' && selected) await client.billingRuleRemove(selected.id);
      else if (selected) await client.billingRuleEdit(selected.id, data);
      else await client.billingRuleAdd({ ...data, userId, groupId });
      edit();
      showNotification(dialog === 'remove' ? 'Правило удалено' : 'Правило сохранено');
      await Promise.all([rules.refetch(), cache.invalidateQueries({ queryKey: ['task-estimate'] })]);
    } catch {
      setError('Не удалось подтвердить изменение. Обновите список и проверьте пользователя и команду.');
    } finally {
      setBusy(false);
      setDialog(undefined);
    }
  }

  const rows = records.filter((r) =>
    [title(r.userId, r.groupId), r.description].join(' ').toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const price = formatDecimalAmount(preview) + ' GF';
  const detail = receipt.data?.billing;
  return (
    <section className="template-admin credit-admin">
      <header className="template-admin-head">
        <h1>Ценообразование</h1>
      </header>
      <div className="template-panel">
        <SectionHeading primary>Общая наценка {signed(markup)}</SectionHeading>
        <small>
          Сначала рассчитывается розничная цена. К ней применяется одно условие выбранного кошелька.
        </small>
        <label htmlFor="rule-filter">Поиск по номеру пользователя, команде или комментарию</label>
        <input id="rule-filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {rules.isPending ? (
          <LoadingIndicator label="Загружаем правила" />
        ) : rules.isError ? (
          <p role="alert">Не удалось загрузить правила.</p>
        ) : !rows.length ? (
          <small>{filter ? 'Совпадений нет' : 'Правил пока нет'}</small>
        ) : (
          rows.map((r) => (
            <div key={r.id} className="credit-recipient">
              <div>
                <strong>
                  {title(r.userId, r.groupId)} · {signed(r.percent)}
                </strong>
                {r.description && <p className="form-description">{r.description}</p>}
              </div>
              <div>
                {hasPermission('billing-rule', 'edit') && (
                  <button className="button" disabled={busy} onClick={() => edit(r)}>
                    Изменить
                  </button>
                )}
                {hasPermission('billing-rule', 'remove') && (
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => {
                      edit(r);
                      setDialog('remove');
                    }}
                  >
                    Удалить
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {canSave && (
        <form
          className="template-panel"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !duplicate) setDialog('save');
          }}
        >
          <SectionHeading>{selected ? 'Изменить правило' : 'Новое правило'}</SectionHeading>
          <SelectControl
            aria-label="Область действия"
            value={scope}
            disabled={!!selected || busy}
            onChange={(e) => setScope(Number(e.target.value))}
          >
            {scopes.map((label, i) => (
              <option key={i} value={i}>
                {label}
              </option>
            ))}
          </SelectControl>
          {scope >= 2 && (
            <label>
              Номер команды
              <input
                inputMode="numeric"
                disabled={!!selected}
                value={group}
                onChange={(e) => setGroup(e.target.value)}
              />
            </label>
          )}
          {scope % 2 === 1 && (
            <>
              <label htmlFor="pricing-user">Номер пользователя</label>
              {hasPermission('user', 'search') ? (
                <UserSearch
                  id="pricing-user"
                  session={session}
                  input={user}
                  lookup={!!Number(user)}
                  pending={!!selected || busy}
                  onChange={setUser}
                  onChoose={(item) => setUser(String(item.id))}
                />
              ) : (
                <input
                  id="pricing-user"
                  inputMode="numeric"
                  disabled={!!selected}
                  value={user}
                  onChange={(e) => setUser(e.target.value)}
                />
              )}
            </>
          )}
          <label>
            {scope ? 'Корректировка, %' : 'Наценка, %'}
            <input
              inputMode="decimal"
              value={percent}
              onChange={(e) => setPercent(e.target.value)}
              placeholder={scope ? 'Например, −20' : 'Например, 50'}
            />
          </label>
          <small>
            {scope
              ? 'Минус даёт скидку, плюс — надбавку. 0% сохраняет розничную цену.'
              : 'Укажите неотрицательное число.'}{' '}
            До двух знаков после запятой.
          </small>
          <label>
            Комментарий
            <input maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} />
          </label>
          {valid && duplicate ? (
            <p role="alert">Такое правило уже есть. Измените его в списке.</p>
          ) : (
            valid && <strong>При базе 100 GF клиент заплатит {price}</strong>
          )}
          {valid && MathUtil.lessThan(preview, '100') && <p role="alert">Итог ниже базовой стоимости.</p>}
          <div className="credit-recipient">
            <button className="button primary" disabled={!valid || busy || duplicate || !rules.isSuccess}>
              Сохранить
            </button>
            {selected && (
              <button type="button" className="button" onClick={() => edit()}>
                Отмена
              </button>
            )}
          </div>
        </form>
      )}
      {canRead && (
        <form
          className="template-panel"
          onSubmit={(e) => {
            e.preventDefault();
            setLookup(Number(operation));
          }}
        >
          <SectionHeading>Расчёт операции</SectionHeading>
          <label htmlFor="price-operation">Номер транзакции</label>
          <div className="credit-field-row">
            <input
              id="price-operation"
              value={operation}
              inputMode="numeric"
              onChange={(e) => {
                setOperation(e.target.value);
                setLookup(0);
              }}
            />
            <button className="button" disabled={!validId(Number(operation))}>
              Найти
            </button>
          </div>
          {!!lookup &&
            (receipt.isPending ? (
              <LoadingIndicator label="Ищем операцию" />
            ) : receipt.isError ? (
              <p role="alert">Ошибка загрузки</p>
            ) : detail ? (
              <>
                <span>
                  База {formatDecimalAmount(detail.baseAmount)} GF · наценка {signed(detail.markupPercent)}
                </span>
                <span>
                  Розничная цена {formatDecimalAmount(detail.retailAmount)} GF · корректировка{' '}
                  {signed(detail.adjustmentPercent)}
                </span>
                {receipt.data?.rates?.map((r) => (
                  <small key={r.from}>
                    {r.from} → {r.to} · {r.value}
                  </small>
                ))}
                <strong>Итого {formatDecimalAmount(detail.amount)} GF</strong>
              </>
            ) : (
              <small>Нет сохранённого расчёта</small>
            ))}
        </form>
      )}
      {dialog && (
        <Modal
          title={dialog === 'remove' ? 'Удалить правило?' : 'Сохранить правило?'}
          closeDisabled={busy}
          onClose={() => {
            setDialog(undefined);
            if (dialog === 'remove') edit();
          }}
        >
          <p>
            {title(userId, groupId)} · {signed(rate)}
          </p>
          <p>При базе 100 GF итог составит {price}. Изменения затронут только новые запуски.</p>
          <ModalFooter>
            <button
              className="button"
              disabled={busy}
              onClick={() => {
                setDialog(undefined);
                if (dialog === 'remove') edit();
              }}
            >
              Отмена
            </button>
            <button className="button primary" disabled={busy} onClick={() => void submit()}>
              Подтвердить
            </button>
          </ModalFooter>
        </Modal>
      )}
    </section>
  );
}
