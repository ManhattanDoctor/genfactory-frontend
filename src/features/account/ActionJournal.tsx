import { LoadError } from '../../components/LoadError';
import { formatNumber } from '../../lib/formatNumber';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  History,
  FilePlus,
  FileMinus,
  KeyRound,
  type LucideIcon,
  Users,
  Pencil,
  Trash2,
  UserPlus,
  UserRoundPen,
  UserMinus,
  MailPlus,
  MailPen,
  MailMinus,
  MailCheck,
  ArrowDownLeft,
  ArrowUpRight,
  SlidersHorizontal,
} from 'lucide-react';
import type { Action, ActionType, IActionSettings } from '../../../.gnosis-client/action';
import type { IActionListDtoResponse } from '../../../.gnosis-client/api/action';
import { TimePeriod } from '../../../.gnosis-client/coin/TimePeriod';
import { PreviewPlaceholder } from '../../components/FilePlaceholder';
import { SectionHeading } from '../../components/SectionHeading';
import { LoadingRows } from '../../components/Skeleton';
import { DateControl, SelectControl } from '../../components/SelectControl';
import { SearchControl } from '../../components/SearchControl';
import { UserSearch } from '../../components/UserSearch';
import { UserAvatar } from '../../components/UserAvatar';
import { useAuth } from '../auth/AuthProvider';
import type { GroupMember } from '../../../.gnosis-client/group/GroupMember';
import { memberName } from './memberName';
import { request } from '../../lib/api';
import { formatBalance, currencyLabel, groupLimitPeriods } from '../../lib/money';
import { statisticsPeriod } from './statisticsPeriod';
import './account.css';

const actions: Record<ActionType, { title: string; icon: LucideIcon }> = {
  FILE_GROUP_ADDED: { title: 'Файл добавлен в команду', icon: FilePlus },
  FILE_GROUP_REMOVED: { title: 'Доступ команды к файлу отозван', icon: FileMinus },
  USER_TOKEN_ADDED: { title: 'Создание API-ключа', icon: KeyRound },
  USER_TOKEN_CHANGED: { title: 'Изменение API-ключа', icon: KeyRound },
  USER_TOKEN_REMOVED: { title: 'Отзыв API-ключа', icon: KeyRound },
  GROUP_ADDED: { title: 'Создание команды', icon: Users },
  GROUP_CHANGED: { title: 'Переименование команды', icon: Pencil },
  GROUP_REMOVED: { title: 'Удаление команды', icon: Trash2 },
  GROUP_MEMBER_ADDED: { title: 'Добавление участника', icon: UserPlus },
  GROUP_MEMBER_CHANGED: { title: 'Изменение участника', icon: UserRoundPen },
  GROUP_MEMBER_REMOVED: { title: 'Исключение участника', icon: UserMinus },
  GROUP_INVITATION_ADDED: { title: 'Создание приглашения', icon: MailPlus },
  GROUP_INVITATION_CHANGED: { title: 'Изменение приглашения', icon: MailPen },
  GROUP_INVITATION_REMOVED: { title: 'Отмена приглашения', icon: MailMinus },
  GROUP_INVITATION_ACCEPTED: { title: 'Принятие приглашения', icon: MailCheck },
  GROUP_BUDGET_TOPPED_UP: { title: 'Пополнение команды', icon: ArrowDownLeft },
  GROUP_BUDGET_WITHDRAWN: { title: 'Вывод из команды', icon: ArrowUpRight },
  BILLING_RULE_ADDED: { title: 'Добавлено ценовое правило', icon: SlidersHorizontal },
  BILLING_RULE_CHANGED: { title: 'Изменено ценовое правило', icon: SlidersHorizontal },
  BILLING_RULE_REMOVED: { title: 'Удалено ценовое правило', icon: SlidersHorizontal },
  COIN_BALANCE_CORRECTED: { title: 'Корректировка баланса', icon: SlidersHorizontal },
};

function settings(value?: IActionSettings) {
  if (!value) return '';
  const limit = value.limit;
  return [
    value.name,
    value.percent != null && `${value.percent}%`,
    value.description,
    value.expired &&
      `до ${new Date(value.expired).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })} МСК`,
    value.permissions && (value.permissions.length ? value.permissions.join(', ') : 'Без разрешений'),
    value.role && (value.role === 'ADMIN' ? 'Администратор' : 'Участник'),
    value.role &&
      (limit ? `${formatNumber(limit.value)} · ${groupLimitPeriods[limit.period ?? 'total']}` : 'Без лимита'),
  ]
    .filter(Boolean)
    .join(' · ');
}

function JournalUserFilter({
  id,
  label,
  session,
  members,
  selection,
  onSelect,
}: {
  id: string;
  label: string;
  session: string;
  members?: GroupMember[];
  selection?: number;
  onSelect: (id?: number) => void;
}) {
  const { hasPermission } = useAuth();
  const [input, setInput] = useState('');
  const field = {
    id,
    input,
    pending: false,
    onChange: (value: string) => {
      setInput(value);
      if (selection !== undefined) onSelect(undefined);
    },
  };
  function choose(id: number, name: string) {
    setInput(`${name} · № ${id}`);
    onSelect(id);
  }
  const term = input.trim().toLocaleLowerCase();
  const options =
    !term || selection !== undefined
      ? []
      : (members ?? [])
          .filter((member) =>
            [
              memberName(member),
              member.user?.preferences?.email,
              member.user?.login,
              String(member.userId),
            ].some((value) => value?.toLocaleLowerCase().includes(term)),
          )
          .map((member) => ({
            id: member.userId,
            name: memberName(member),
            picture: member.user?.preferences?.picture,
          }));
  if (
    /^[1-9]\d*$/.test(term) &&
    Number.isSafeInteger(Number(term)) &&
    !options.some((item) => item.id === Number(term))
  ) {
    options.push({ id: Number(term), name: 'Пользователь', picture: undefined });
  }
  return (
    <div className="setting-field">
      <label htmlFor={id}>{label}</label>
      {members === undefined && hasPermission('user', 'search') ? (
        <UserSearch
          {...field}
          session={session}
          lookup={selection !== undefined}
          onChoose={(user) =>
            choose(user.id, user.preferences?.name || user.preferences?.email || user.login)
          }
        />
      ) : (
        <SearchControl
          {...field}
          listLabel={label}
          placeholder={members ? 'Имя, email или ID' : 'ID пользователя'}
          options={options}
          label={(item) => item.name}
          icon={(item) => <UserAvatar src={item.picture} />}
          onChoose={(item) => choose(item.id, item.name)}
        />
      )}
    </div>
  );
}

export default function ActionJournal({
  session,
  userId,
  groupId,
  members,
}: {
  session: string;
  userId: number;
  groupId?: number;
  members?: GroupMember[];
}) {
  const [filters, setFilters] = useState('');
  const [page, setPage] = useState(0);
  const [actor, setActor] = useState<number>();
  const [user, setUser] = useState<number>();
  const scope = groupId ? `/group/${groupId}/action` : '/management/action';
  const query = useQuery({
    queryKey: ['actions', userId, scope, filters, actor, user, page],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams(filters);
      if (actor !== undefined) params.set('actorId', String(actor));
      if (user !== undefined) params.set('userId', String(user));
      params.set('pageIndex', String(page));
      params.set('pageSize', '20');
      return request<IActionListDtoResponse>(`${scope}?${params}`, { signal }, session);
    },
  });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const [filterError, setFilterError] = useState('');
  function updateFilters(event: FormEvent<HTMLFormElement>) {
    if (event.target instanceof HTMLInputElement && !event.target.name) return;
    clearTimeout(timer.current);
    const form = event.currentTarget;
    const values = new FormData(form);
    const from = String(values.get('from') || '');
    const to = String(values.get('to') || '');
    const error = !form.checkValidity()
      ? 'Проверьте значения фильтров.'
      : from && to && from > to
        ? 'Дата окончания должна быть не раньше даты начала.'
        : '';
    setFilterError(error);
    if (error) return;
    const params = new URLSearchParams();
    for (const [key, raw] of values) {
      const value = String(raw);
      if (!value) continue;
      if (key === 'from' || key === 'to') {
        const period = statisticsPeriod(TimePeriod.DAY, 0, new Date(value + 'T12:00:00Z'));
        params.set(key, period[key].toISOString());
      } else params.set(key, value);
    }
    const apply = () => {
      setPage(0);
      setFilters(params.toString());
    };
    if (event.target instanceof HTMLInputElement && event.target.type === 'number' && event.target.value) {
      timer.current = setTimeout(apply, 300);
    } else apply();
  }
  function facts(action: Action) {
    const d = action.details;
    return [
      action.actorId ? `Автор № ${action.actorId}` : 'Автоматически',
      action.userId && `Пользователь № ${action.userId}`,
      !groupId && action.groupId && `Команда № ${action.groupId}`,
      d.fileId && [d.fileName && `«${d.fileName}»`, `Файл № ${d.fileId}`].filter(Boolean).join(' · '),
      d.userTokenId && `Ключ № ${d.userTokenId}`,
      d.email,
      [settings(d.previous), settings(d.current)].filter(Boolean).join(' → '),
      d.amount != null && d.coinId && `${formatBalance(d.amount, d.coinId)} ${currencyLabel(d.coinId)}`,
      d.paymentTransactionId && `Операция № ${d.paymentTransactionId}`,
      d.reason,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  const journal = (
    <section className="account-card account-list-card">
      <header className="account-list-header">
        <SectionHeading>Журнал действий</SectionHeading>
      </header>
      <form className="action-filters" onChange={updateFilters} onSubmit={(event) => event.preventDefault()}>
        <label className="setting-field">
          <span>Действие</span>
          <SelectControl name="type">
            <option value="">Все действия</option>
            {Object.entries(actions)
              .filter(([type]) => !groupId || type.startsWith('GROUP_') || type.startsWith('FILE_GROUP_'))
              .map(([type, { title }]) => (
                <option key={type} value={type}>
                  {title}
                </option>
              ))}
          </SelectControl>
        </label>
        <JournalUserFilter
          id="action-actor"
          label="Автор"
          session={session}
          members={members}
          selection={actor}
          onSelect={(id) => {
            setActor(id);
            setPage(0);
          }}
        />
        <JournalUserFilter
          id="action-user"
          label="Пользователь"
          session={session}
          members={members}
          selection={user}
          onSelect={(id) => {
            setUser(id);
            setPage(0);
          }}
        />
        {!groupId && (
          <label className="setting-field">
            <span>Команда · ID</span>
            <input className="input" type="number" step="1" min="1" name="groupId" />
          </label>
        )}
        <label className="setting-field">
          <span>Дата начала</span>
          <DateControl className="input" name="from" />
        </label>
        <label className="setting-field">
          <span>Дата окончания</span>
          <DateControl className="input" name="to" />
        </label>
      </form>
      {filterError ? (
        <p className="inline-error" role="alert">
          {filterError}
        </p>
      ) : query.isPending ? (
        <LoadingRows label="Загружаем журнал…" />
      ) : query.error ? (
        <LoadError title="Не удалось загрузить журнал" onRetry={() => void query.refetch()} />
      ) : !query.data.items.length ? (
        <div className="transaction-empty" role="status">
          {filters || actor !== undefined || user !== undefined ? (
            <h3>Действий по выбранным фильтрам нет.</h3>
          ) : (
            <>
              <h3>В журнале пока нет записей</h3>
              <p>
                {groupId
                  ? 'Здесь появятся изменения участников, приглашений и баланса команды.'
                  : 'Здесь появятся изменения команд, приглашений и балансов.'}
              </p>
            </>
          )}
        </div>
      ) : (
        <ol className="transaction-list">
          {query.data.items.map((action) => {
            const Icon = actions[action.type]?.icon ?? History;
            const title = actions[action.type]?.title ?? action.type;
            return (
              <li key={action.id} className="transaction-row action-row">
                <div className="transaction-preview" aria-hidden="true">
                  <PreviewPlaceholder icon={Icon} label={title} />
                </div>
                <h3>{title}</h3>
                <time className="small muted">
                  {new Date(action.date).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })} МСК
                </time>
                <p>{facts(action)}</p>
              </li>
            );
          })}
        </ol>
      )}
      {!filterError && query.data && query.data.pages > 1 && (
        <div className="pagination">
          <button
            className="button"
            aria-label="Предыдущая страница"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <span>
            {formatNumber(page + 1)} / {formatNumber(query.data.pages)}
          </span>
          <button
            className="button"
            aria-label="Следующая страница"
            disabled={page + 1 >= query.data.pages}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
    </section>
  );
  return groupId ? journal : <div className="page-content page-enter account-page">{journal}</div>;
}
