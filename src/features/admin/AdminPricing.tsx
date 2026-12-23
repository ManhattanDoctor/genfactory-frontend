import { ResourceType, ResourceScope } from '../../../.gnosis-client/Permission';
import { MathUtil } from '@ts-core/common';
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { IBillingRule } from '../../../.gnosis-client/api/coin/IBillingRuleDto';
import { Modal, ModalFooter } from '../../components/Modal';
import { SelectControl } from '../../components/SelectControl';
import { SectionHeading } from '../../components/SectionHeading';
import { LoadingRows } from '../../components/Skeleton';
import { LoadError } from '../../components/LoadError';
import { showNotification } from '../../components/Notification';
import { AccountTargetFields, type AccountTarget } from './AccountTarget';
import { formatDecimalAmount } from '../../lib/formatNumber';
import { useAuth } from '../auth/AuthProvider';
import { CoinRatePanel } from './CoinRatePanel';
import { GenfactoryClient } from './GenfactoryClient';
import '../account/account-form-dialog.css';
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
  const { hasPermission } = useAuth();
  const client = useMemo(() => new GenfactoryClient(session, location.origin), [session]);
  const cache = useQueryClient();
  const [scope, setScope] = useState(1);
  const [target, setTarget] = useState<AccountTarget>({});
  const [filters, setFilters] = useState<AccountTarget>({});
  const [percent, setPercent] = useState('');
  const [comment, setComment] = useState('');
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<IBillingRule>();
  const [dialog, setDialog] = useState<'edit' | 'save' | 'remove'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canListRules = hasPermission(ResourceType.BILLING_RULE, ResourceScope.LIST);
  const rules = useQuery({
    enabled: canListRules,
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
  const records = rules.data ?? [];
  const markup = records.find((r) => !r.userId && !r.groupId)?.percent ?? '0';
  const userId = scope % 2 ? target.user?.id : undefined;
  const groupId = scope >= 2 ? target.group?.id : undefined;
  const normalized = percent.trim().replace(',', '.').replace('−', '-').replace(/^\+/, '');
  const valid =
    (scope % 2 === 0 || !!userId) &&
    (scope < 2 || !!groupId) &&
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
  const canSave = hasPermission(ResourceType.BILLING_RULE, selected ? ResourceScope.EDIT : ResourceScope.ADD);

  function edit(rule?: IBillingRule, action: 'edit' | 'remove' = 'edit') {
    setDialog(action);
    setSelected(rule);
    setScope(rule ? (rule.userId ? 1 : 0) + (rule.groupId ? 2 : 0) : 1);
    setTarget({
      user: rule?.userId ? { id: rule.userId, input: String(rule.userId) } : undefined,
      group: rule?.groupId ? { id: rule.groupId, input: String(rule.groupId) } : undefined,
    });
    setPercent(rule?.percent ?? '');
    setComment(rule?.description ?? '');
    setError('');
  }

  async function submit() {
    if (busy || !dialog || dialog === 'edit') return;
    setBusy(true);
    setError('');
    try {
      const data = { percent: normalized, description: comment.trim() };
      if (dialog === 'remove' && selected) await client.billingRuleRemove(selected.id);
      else if (selected) await client.billingRuleEdit(selected.id, data);
      else await client.billingRuleAdd({ ...data, userId, groupId });
      setDialog(undefined);
      showNotification(dialog === 'remove' ? 'Правило удалено' : 'Правило сохранено');
      await Promise.all([rules.refetch(), cache.invalidateQueries({ queryKey: ['task-estimate'] })]);
    } catch {
      setError('Не удалось подтвердить изменение. Обновите список и проверьте пользователя и команду.');
    } finally {
      setBusy(false);
    }
  }

  const filtered = !!(filter.trim() || filters.user?.input.trim() || filters.group?.input.trim());
  const rows = records.filter(
    (r) =>
      (!filters.user?.input.trim() || (!!filters.user.id && filters.user.id === r.userId)) &&
      (!filters.group?.input.trim() || (!!filters.group.id && filters.group.id === r.groupId)) &&
      (r.description ?? '').toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const price = formatDecimalAmount(preview) + ' GF';
  return (
    <section className="template-admin credit-admin pricing-admin">
      <header className="template-admin-head">
        <h1>Ценообразование</h1>
      </header>
      {hasPermission(ResourceType.COIN_RATE, ResourceScope.LIST) && (
        <CoinRatePanel
          session={session}
          client={client}
          canAdd={hasPermission(ResourceType.COIN_RATE, ResourceScope.ADD)}
        />
      )}
      {canListRules && (
        <div className="template-panel">
          <div className="pricing-summary">
            <div>
              <SectionHeading primary>
                {rules.isSuccess ? 'Общая наценка ' + signed(markup) : 'Общая наценка'}
              </SectionHeading>
              <small>
                Сначала рассчитывается розничная цена. К ней применяется одно условие выбранного кошелька.
              </small>
            </div>
            {hasPermission(ResourceType.BILLING_RULE, ResourceScope.ADD) && (
              <button className="button primary" disabled={!rules.isSuccess} onClick={() => edit()}>
                Новое правило
              </button>
            )}
          </div>
          <div className="pricing-filters">
            <AccountTargetFields session={session} value={filters} onChange={setFilters} />
            <div className="setting-field">
              <label htmlFor="rule-filter">Комментарий</label>
              <input
                id="rule-filter"
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
          </div>
          {rules.isPending ? (
            <LoadingRows label="Загружаем правила…" />
          ) : rules.isError ? (
            <LoadError
              title="Не удалось загрузить правила"
              onRetry={() => void rules.refetch()}
              disabled={rules.isFetching}
            />
          ) : !rows.length ? (
            <div className="transaction-empty" role="status">
              {filtered ? (
                <>
                  <h3>Правила не найдены</h3>
                  <p>Попробуйте изменить условия поиска.</p>
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      setFilters({});
                      setFilter('');
                    }}
                  >
                    Сбросить фильтры
                  </button>
                </>
              ) : (
                <>
                  <h3>Нет правил ценообразования</h3>
                  <p>Здесь появятся общая наценка, скидки и надбавки для пользователей и команд.</p>
                </>
              )}
            </div>
          ) : (
            rows.map((r) => (
              <div key={r.id} className="pricing-rule">
                <div>
                  <strong>
                    {title(r.userId, r.groupId)} · {signed(r.percent)}
                  </strong>
                  {r.description && <small>{r.description}</small>}
                </div>
                <div className="pricing-actions">
                  {hasPermission(ResourceType.BILLING_RULE, ResourceScope.EDIT) && (
                    <button className="button" disabled={busy} onClick={() => edit(r)}>
                      Изменить
                    </button>
                  )}
                  {hasPermission(ResourceType.BILLING_RULE, ResourceScope.REMOVE) && (
                    <button className="button" disabled={busy} onClick={() => edit(r, 'remove')}>
                      Удалить
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
      {dialog === 'edit' && canSave && (
        <Modal
          className="account-form-dialog"
          title={selected ? 'Изменить правило' : 'Новое правило'}
          onClose={() => setDialog(undefined)}
        >
          <form
            className="file-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (valid && !duplicate && rules.isSuccess) {
                setError('');
                setDialog('save');
              }
            }}
          >
            <div className="setting-field">
              <label htmlFor="pricing-scope">Область действия</label>
              <SelectControl
                id="pricing-scope"
                value={scope}
                disabled={!!selected || busy}
                onChange={(e) => {
                  setScope(Number(e.target.value));
                  setTarget({});
                }}
              >
                {scopes.map((label, i) => (
                  <option key={i} value={i}>
                    {label}
                  </option>
                ))}
              </SelectControl>
            </div>
            <AccountTargetFields
              session={session}
              scope={scope}
              value={target}
              onChange={setTarget}
              disabled={!!selected || busy}
            />
            <div className="setting-field">
              <label className="setting-field">
                {scope ? 'Корректировка, %' : 'Наценка, %'}
                <input
                  aria-describedby="pricing-hint"
                  inputMode="decimal"
                  value={percent}
                  onChange={(e) => setPercent(e.target.value)}
                  placeholder={scope ? 'Например, −20' : 'Например, 50'}
                />
              </label>
              <p className="form-description" id="pricing-hint">
                {scope
                  ? 'Минус даёт скидку, плюс — надбавку. 0% сохраняет розничную цену.'
                  : 'Укажите неотрицательное число.'}{' '}
                До двух знаков после запятой.
              </p>
            </div>
            <label className="setting-field">
              Комментарий
              <input maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} />
            </label>
            {valid && duplicate ? (
              <p className="inline-error" role="alert">
                Такое правило уже есть. Измените его в списке.
              </p>
            ) : (
              valid && <strong>При базе 100 GF клиент заплатит {price}</strong>
            )}
            {valid && MathUtil.lessThan(preview, '100') && (
              <p className="inline-error" role="alert">
                Итог ниже базовой стоимости.
              </p>
            )}

            <ModalFooter className="account-form-actions">
              <button type="button" className="button" onClick={() => setDialog(undefined)}>
                Отмена
              </button>
              <button className="button primary" disabled={!valid || duplicate || !rules.isSuccess}>
                Сохранить
              </button>
            </ModalFooter>
          </form>
        </Modal>
      )}
      {(dialog === 'save' || dialog === 'remove') && (
        <Modal
          className="account-form-dialog"
          title={dialog === 'remove' ? 'Удалить правило?' : 'Сохранить правило?'}
          closeDisabled={busy}
          onClose={() => setDialog(dialog === 'save' ? 'edit' : undefined)}
        >
          <div className="file-form">
            <strong>
              {title(userId, groupId)} · {signed(rate)}
            </strong>
            <p className="form-description">
              При базе 100 GF итог составит {price}. Изменения затронут только новые запуски.
            </p>
            {error && (
              <p className="inline-error" role="alert">
                {error}
              </p>
            )}
            <ModalFooter className="account-form-actions">
              <button
                className="button"
                disabled={busy}
                onClick={() => setDialog(dialog === 'save' ? 'edit' : undefined)}
              >
                {dialog === 'save' ? 'Назад' : 'Отмена'}
              </button>
              <button className="button primary" disabled={busy} onClick={() => void submit()}>
                {dialog === 'remove' ? 'Удалить' : 'Подтвердить'}
              </button>
            </ModalFooter>
          </div>
        </Modal>
      )}
    </section>
  );
}
