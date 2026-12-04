import { AccountBalanceCard } from './AccountBalanceCard';
import { PickerOptionLabel } from '../catalog/PickerOptionLabel';
import '../catalog/model-picker-list.css';
import { memberName } from './memberName';
import { SectionHeading } from '../../components/SectionHeading';
import './account.css';
import { BalanceHistory } from './BalanceHistory';
import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus, Users, Pencil, UserPlus, UserMinus } from 'lucide-react';
import type { IGroupGetDtoResponse as Team } from '../../../.gnosis-client/api/group';
import type { GroupMember } from '../../../.gnosis-client/group/GroupMember';
import { useRealtime } from '../realtime/RealtimeProvider';
import { useAuth } from '../auth/AuthProvider';
import { request } from '../../lib/api';
import { Modal, ModalFooter } from '../../components/Modal';
import { SelectControl } from '../../components/SelectControl';
import { LoadingRows } from '../../components/Skeleton';
import { UserAvatar } from '../../components/UserAvatar';
import { UserSearch } from '../../components/UserSearch';
import { showNotification } from '../../components/Notification';
import { currencyLabel, formatBalance, groupLimitPeriods, minorUnits, teamSummary } from '../../lib/money';

type Editor =
  | { kind: 'create' }
  | { kind: 'rename' | 'add'; teamId: number }
  | { kind: 'edit' | 'remove'; teamId: number; memberId: number };

export function AccountTeams({ userId, session }: { userId: number; session: string }) {
  const { hasPermission, groups: teams } = useAuth();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const canCreate = hasPermission('group', 'add');
  return (
    <section className="account-card account-teams account-list-card" id="teams">
      <div className="balance-head account-list-header">
        <SectionHeading>Команды</SectionHeading>
        {canCreate && (
          <button
            type="button"
            className="icon-button"
            aria-label="Создать команду"
            title="Создать команду"
            onClick={() => setCreating(true)}
          >
            <Plus size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {teams.isPending ? (
        <LoadingRows label="Загружаем команды…" />
      ) : teams.isError ? (
        <div className="inline-error" role="alert">
          Не удалось загрузить команды.{' '}
          <button className="button" onClick={() => void teams.refetch()}>
            Повторить
          </button>
        </div>
      ) : teams.data?.length ? (
        <div className="team-list">
          {teams.data.map((item) => (
            <Link key={item.id} className="team-list-item" to={`/group/${item.id}`}>
              <PickerOptionLabel title={item.name} summary={teamSummary(item)} />
              <ChevronRight size={16} />
            </Link>
          ))}
        </div>
      ) : (
        <p className="muted">Вы пока не состоите в командах.</p>
      )}
      {creating && canCreate && (
        <TeamEditor
          editor={{ kind: 'create' }}
          userId={userId}
          session={session}
          onClose={() => setCreating(false)}
          onCreated={(id) => navigate(`/group/${id}`)}
        />
      )}
    </section>
  );
}

export function AccountTeamPage({ id, userId, session }: { id: number; userId: number; session: string }) {
  const { hasPermission } = useAuth();
  const detail = useQuery({
    queryKey: ['groups', userId, id],
    queryFn: ({ signal }) => request<Team>(`/group/${id}`, { signal }, session),
    retry: false,
  });
  const [funding, setFunding] = useState(false);
  const [editor, setEditor] = useState<Exclude<Editor, { kind: 'create' }>>();
  const team = detail.isSuccess ? detail.data : undefined;
  const manage =
    team && (team.ownerId === userId || team.member?.role === 'ADMIN' || hasPermission('group', 'edit'));
  const canSearch = hasPermission('user', 'search');
  const member =
    editor && 'memberId' in editor ? team?.members?.find((item) => item.id === editor.memberId) : undefined;
  const editable =
    editor &&
    manage &&
    (editor.kind !== 'add' || canSearch) &&
    (!('memberId' in editor) || (member && member.userId !== team.ownerId));
  return (
    <div className="page-content page-enter account-page team-page">
      <Link to="/account#teams" className="team-back">
        <ChevronLeft size={16} />К командам
      </Link>
      <div className={team ? 'account-grid' : 'account-card'}>
        {detail.isPending ? (
          <LoadingRows label="Загружаем команду…" />
        ) : detail.isError ? (
          <div role="alert">
            Не удалось загрузить команду.{' '}
            <button className="button" onClick={() => void detail.refetch()}>
              Повторить
            </button>
          </div>
        ) : !team ? (
          <p>Команда недоступна.</p>
        ) : (
          <>
            <section className="account-card profile-card">
              <div className="profile-row">
                <div className="avatar">
                  <Users aria-hidden="true" />
                </div>
                <div className="team-profile-info">
                  <SectionHeading primary>{team.name}</SectionHeading>
                  <p className="muted">Команда № {team.id}</p>
                </div>
                {manage && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Переименовать"
                    title="Переименовать"
                    onClick={() => setEditor({ kind: 'rename', teamId: id })}
                  >
                    <Pencil size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            </section>
            <AccountBalanceCard
              title="Баланс команды"
              balances={[[team.coinId, team.budget ?? '—']]}
              topUpLabel="Пополнить баланс команды"
              onTopUp={manage ? () => setFunding(true) : undefined}
            />
          </>
        )}
      </div>
      {team && !detail.isError && (
        <section className="account-card account-list-card">
          <header className="team-page-heading account-list-header">
            <SectionHeading>{team.members?.length ? 'Участники' : 'Моё участие'}</SectionHeading>
            {manage && canSearch && (
              <button
                type="button"
                className="icon-button"
                aria-label="Добавить участника"
                title="Добавить участника"
                onClick={() => setEditor({ kind: 'add', teamId: id })}
              >
                <UserPlus size={16} aria-hidden="true" />
              </button>
            )}
          </header>
          {(team.members?.length ? team.members : team.member ? [team.member] : []).map((person) => (
            <div key={person.id} className="team-member">
              <UserAvatar src={person.user?.preferences?.picture} />
              <div>
                <strong>{memberName(person)}</strong>
                <p className="small muted">
                  {person.userId === team.ownerId
                    ? 'Владелец'
                    : person.role === 'ADMIN'
                      ? 'Администратор'
                      : 'Участник'}{' '}
                  ·{' '}
                  {person.limit == null
                    ? 'Без лимита'
                    : `${person.limit} ${currencyLabel(team.coinId)} · ${groupLimitPeriods[person.limitPeriod ?? 'total']}`}
                </p>
              </div>
              {manage && person.userId !== team.ownerId && (
                <div className="team-member-actions">
                  <button
                    className="icon-button"
                    aria-label={`Изменить настройки: ${memberName(person)}`}
                    title="Изменить настройки"
                    onClick={() => setEditor({ kind: 'edit', teamId: team.id, memberId: person.id })}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`Исключить из команды: ${memberName(person)}`}
                    title="Исключить из команды"
                    onClick={() => setEditor({ kind: 'remove', teamId: team.id, memberId: person.id })}
                  >
                    <UserMinus size={16} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}
      {team && (team.ownerId === userId || team.member?.role === 'ADMIN') && <BalanceHistory team={team} />}
      {funding && manage && team && (
        <TeamTransfer
          key={team.id}
          team={team}
          userId={userId}
          session={session}
          onClose={() => setFunding(false)}
        />
      )}
      {editable && editor && (
        <TeamEditor
          key={JSON.stringify(editor)}
          editor={editor}
          team={team}
          member={member}
          session={session}
          userId={userId}
          onClose={() => setEditor(undefined)}
        />
      )}
    </div>
  );
}

function TeamTransfer({
  team,
  userId,
  session,
  onClose,
}: {
  team: Team;
  userId: number;
  session: string;
  onClose: () => void;
}) {
  const { balances } = useAuth();
  const { connected } = useRealtime();
  const cache = useQueryClient();
  const [amount, setAmount] = useState('');
  const [traceId, setTraceId] = useState(() => crypto.randomUUID());
  const minor = minorUnits(amount);
  const balance = balances[team.coinId] ?? '0';
  const available = BigInt(balance.split('.')[0] || '0');
  const exceeds = minor !== undefined && BigInt(minor) > available;
  const unit = currencyLabel(team.coinId);
  const transfer = useMutation({
    retry: false,
    mutationFn: () =>
      request<void>(
        `/group/${team.id}/budget`,
        {
          method: 'POST',
          body: JSON.stringify({
            groupId: team.id,
            source: 'PERSONAL',
            amount: amount.trim().replace(',', '.'),
            traceId,
          }),
          outcomeHint: 'Проверьте баланс команды перед повтором.',
        },
        session,
      ),
    onSuccess: () => {
      if (!connected || team.member?.userId !== userId) {
        void cache.invalidateQueries({ queryKey: ['groups', userId], exact: true });
        void cache.invalidateQueries({ queryKey: ['groups', userId, team.id], exact: true });
      }
      if (!connected) {
        void cache.invalidateQueries({ queryKey: ['account', session] });
        void cache.invalidateQueries({ queryKey: ['transactions', userId] });
        void cache.invalidateQueries({ queryKey: ['group-transactions', userId, team.id] });
      }
      showNotification(`На счёт команды переведено ${formatBalance(minor, team.coinId)} ${unit}`);
      onClose();
    },
  });
  const valid = !!minor && !exceeds && !transfer.isPending;
  return (
    <Modal
      title="Пополнить баланс команды"
      className="account-form-dialog"
      closeDisabled={transfer.isPending}
      onClose={onClose}
    >
      <form
        className="file-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) transfer.mutate();
        }}
      >
        <p className="form-description">
          С вашего счёта на счёт команды «{team.name}». Доступно {formatBalance(balance, team.coinId)} {unit}.
        </p>
        <label className="setting-field">
          <span>Сумма, {unit}</span>
          <input
            required
            inputMode="decimal"
            maxLength={32}
            placeholder="0,00"
            value={amount}
            disabled={transfer.isPending}
            onChange={(event) => {
              setAmount(event.target.value);
              setTraceId(crypto.randomUUID());
              transfer.reset();
            }}
          />
        </label>
        {exceeds && (
          <p className="inline-error" role="alert">
            Недостаточно средств на личном счёте.
          </p>
        )}
        {transfer.isError && (
          <p className="inline-error" role="alert">
            {transfer.error.message}
          </p>
        )}
        <ModalFooter>
          <button type="button" className="button" disabled={transfer.isPending} onClick={onClose}>
            Отмена
          </button>
          <button className="button primary" disabled={!valid} aria-busy={transfer.isPending}>
            Перевести
          </button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

function TeamEditor({
  editor,
  team,
  member,
  session,
  userId,
  onClose,
  onCreated,
}: {
  editor: Editor;
  team?: Team;
  member?: GroupMember;
  session: string;
  userId: number;
  onClose: () => void;
  onCreated?: (id: number) => void;
}) {
  const cache = useQueryClient();
  const { connected } = useRealtime();
  const [name, setName] = useState(editor.kind === 'rename' ? (team?.name ?? '') : '');
  const [input, setInput] = useState('');
  const [person, setPerson] = useState<number>();
  const [role, setRole] = useState<string>(member?.role ?? 'MEMBER');
  const [limit, setLimit] = useState(member?.limit ?? '');
  const [period, setPeriod] = useState<string>(member?.limitPeriod ?? 'total');
  const naming = editor.kind === 'create' || editor.kind === 'rename';
  const adding = editor.kind === 'add';
  const removing = editor.kind === 'remove';
  const duplicate = adding && person !== undefined && team?.members?.some((item) => item.userId === person);
  const amount = limit.trim().replace(',', '.');
  const valid = naming
    ? name.trim().length >= 3
    : removing ||
      ((!adding || person !== undefined) && !duplicate && (!amount || /^\d+(?:\.\d+)?$/.test(amount)));
  const save = useMutation({
    retry: false,
    mutationFn: async () => {
      if (naming) {
        const created = editor.kind === 'create';
        const result = await request<Team>(
          created ? '/group' : `/group/${team!.id}`,
          { method: created ? 'POST' : 'PUT', body: JSON.stringify({ name: name.trim() }) },
          session,
        );
        return created ? result.id : undefined;
      }
      const path = adding ? `/group/${team!.id}/member` : `/group/member/${member!.id}`;
      await request(
        path,
        {
          method: removing ? 'DELETE' : adding ? 'POST' : 'PUT',
          body: removing
            ? undefined
            : JSON.stringify({
                userId: adding ? person : undefined,
                role,
                limit: amount || null,
                limitPeriod: amount ? period : null,
              }),
        },
        session,
      );
    },
    onSuccess: async (id) => {
      if (!connected || (team && team.member?.userId !== userId)) {
        await Promise.all([
          cache.invalidateQueries({ queryKey: ['groups', userId], exact: true }),
          team && cache.invalidateQueries({ queryKey: ['groups', userId, team.id], exact: true }),
        ]);
      }
      const message = {
        create: 'Команда создана',
        rename: 'Название команды изменено',
        add: 'Участник добавлен',
        edit: 'Настройки участника сохранены',
        remove: 'Участник исключён',
      }[editor.kind];
      showNotification(message);
      onClose();
      if (id !== undefined) onCreated?.(id);
    },
  });
  const title = {
    create: 'Создать команду',
    rename: 'Название команды',
    add: 'Добавить участника',
    edit: 'Настройки участника',
    remove: 'Исключить участника?',
  }[editor.kind];
  return (
    <Modal className="account-form-dialog" title={title} closeDisabled={save.isPending} onClose={onClose}>
      <form
        className="file-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !save.isPending) save.mutate();
        }}
      >
        {naming ? (
          <label className="setting-field">
            <span>Название команды</span>
            <input
              required
              minLength={3}
              maxLength={256}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
        ) : removing ? (
          <p>
            {memberName(member!)} потеряет доступ к командным файлам и бюджету команды «{team?.name}».
          </p>
        ) : (
          <>
            {adding ? (
              <div className="setting-field">
                <label htmlFor="team-member">Пользователь</label>
                <UserSearch
                  id="team-member"
                  session={session}
                  input={input}
                  lookup={person !== undefined}
                  pending={save.isPending}
                  onChoose={(match) => {
                    setInput(match.preferences?.name || match.login || String(match.id));
                    setPerson(match.id);
                  }}
                  onChange={(value) => {
                    setInput(value);
                    setPerson(undefined);
                  }}
                />
                {duplicate && <p role="status">Уже в команде</p>}
              </div>
            ) : (
              <strong>{memberName(member!)}</strong>
            )}
            <label className="setting-field">
              <span>Роль</span>
              <SelectControl value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="MEMBER">Участник</option>
                <option value="ADMIN">Администратор</option>
              </SelectControl>
            </label>
            <label className="setting-field">
              <span>Лимит расходов, {currencyLabel(team!.coinId)}</span>
              <input
                inputMode="decimal"
                maxLength={128}
                placeholder="Без лимита"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
              />
            </label>
            <label className="setting-field">
              <span>Период лимита</span>
              <SelectControl value={period} onChange={(e) => setPeriod(e.target.value)}>
                {Object.entries(groupLimitPeriods).map(([key, label]) => (
                  <option value={key} key={key}>
                    {label}
                  </option>
                ))}
              </SelectControl>
            </label>
          </>
        )}
        {save.isError && (
          <p className="error" role="alert">
            {save.error.message}
          </p>
        )}
        <ModalFooter>
          <button type="button" className="button" disabled={save.isPending} onClick={onClose}>
            Отмена
          </button>
          <button className="button primary" disabled={!valid || save.isPending} aria-busy={save.isPending}>
            {removing
              ? 'Исключить'
              : adding
                ? 'Добавить'
                : editor.kind === 'create'
                  ? 'Создать'
                  : 'Сохранить'}
          </button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
