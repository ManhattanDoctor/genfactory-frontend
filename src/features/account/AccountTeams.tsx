import { formatNumber } from '../../lib/formatNumber';
import type { GroupBudgetSource } from '../../../.gnosis-client/api/group/IGroupBudgetAddDto';
import { PaymentStatistics } from './PaymentStatistics';
import ActionJournal from './ActionJournal';
import { ChartColumn, History } from 'lucide-react';
import { IconTabs } from '../../components/IconTabs';
import { AccountBalanceCard } from './AccountBalanceCard';
import { PickerOptionLabel } from '../catalog/PickerOptionLabel';
import '../catalog/model-picker-list.css';
import { memberName } from './memberName';
import { SectionHeading } from '../../components/SectionHeading';
import './account.css';
import { BalanceHistory } from './BalanceHistory';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Users,
  Pencil,
  UserPlus,
  UserMinus,
  Trash2,
  Mail,
  ReceiptText,
  X,
} from 'lucide-react';
import type { IGroupGetDtoResponse as Team } from '../../../.gnosis-client/api/group';
import type { GroupMember } from '../../../.gnosis-client/group/GroupMember';
import { getQueryRefreshService } from '../realtime/queryRefresh';
import { useRealtime } from '../realtime/RealtimeProvider';
import { useAuth } from '../auth/AuthProvider';
import { ApiError, request } from '../../lib/api';
import { Modal, ModalFooter } from '../../components/Modal';
import { SelectControl } from '../../components/SelectControl';
import { LoadingRows } from '../../components/Skeleton';
import { UserAvatar } from '../../components/UserAvatar';
import { UserSearch } from '../../components/UserSearch';
import { showNotification } from '../../components/Notification';
import {
  currencyLabel,
  formatBalance,
  formatTeamBudget,
  groupLimitPeriods,
  minorUnits,
  teamSummary,
} from '../../lib/money';

import type { GroupInvitation } from '../../../.gnosis-client/group/GroupInvitation';

type BudgetSource = `${GroupBudgetSource}`;

type Editor =
  | { kind: 'create' }
  | { kind: 'rename' | 'add' | 'invite'; teamId: number }
  | { kind: 'revoke' | 'editInvite'; teamId: number; invitation: GroupInvitation }
  | { kind: 'edit' | 'remove'; teamId: number; memberId: number };

export function AccountTeams({
  userId,
  session,
  canCreate,
}: {
  userId: number;
  session: string;
  canCreate: boolean;
}) {
  const { groups: teams } = useAuth();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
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

const tabs = [
  { key: 'operations', name: 'Операции', icon: <ReceiptText aria-hidden /> },
  { key: 'statistics', name: 'Аналитика', icon: <ChartColumn aria-hidden /> },
  { key: 'members', name: 'Участники', icon: <Users aria-hidden /> },
  { key: 'invitations', name: 'Приглашения', icon: <Mail aria-hidden /> },
  { key: 'actions', name: 'Журнал действий', icon: <History aria-hidden /> },
] as const;

export function AccountTeamPage({ id, userId, session }: { id: number; userId: number; session: string }) {
  const { hasPermission } = useAuth();
  const detail = useQuery({
    queryKey: ['groups', userId, id],
    queryFn: ({ signal }) => request<Team>(`/group/${id}`, { signal }, session),
    retry: false,
  });
  const [source, setSource] = useState<BudgetSource>();
  const [editor, setEditor] = useState<Exclude<Editor, { kind: 'create' }>>();
  const team = detail.isSuccess ? detail.data : undefined;
  const isOwner = team?.ownerId === userId;
  const canManageBudget = team && (isOwner || team.member?.role === 'ADMIN');
  const manage = team && (canManageBudget || hasPermission('group', 'edit'));
  const location = useLocation();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const canDelete = team && (team.ownerId === userId || hasPermission('group', 'remove'));
  const [deleteId, setDeleteId] = useState<number>();
  const deletion = useMutation({
    retry: false,
    mutationFn: (teamId: number) => request<void>(`/group/${teamId}`, { method: 'DELETE' }, session),
    onSuccess: (_, teamId) => {
      getQueryRefreshService(cache, userId, session).receive({
        name: 'GroupRemovedEvent',
        data: { id: teamId },
      });
      setDeleteId(undefined);
      navigate('/account#teams', { replace: true });
      showNotification('Команда удалена');
    },
  });
  const teamTabs = tabs.filter((item) => isOwner || item.key !== 'actions');
  const selectedTab = teamTabs.find((item) => location.hash === '#' + item.key)?.key ?? 'operations';
  const tab = canManageBudget ? selectedTab : 'members';
  const canSearch = hasPermission('user', 'search');
  const member =
    editor && 'memberId' in editor ? team?.members?.find((item) => item.id === editor.memberId) : undefined;
  const editable =
    editor &&
    manage &&
    editor.teamId === id &&
    ((editor.kind !== 'invite' && !('invitation' in editor)) || canManageBudget) &&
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
                {canDelete && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Удалить команду"
                    title="Удалить команду"
                    onClick={() => {
                      deletion.reset();
                      setDeleteId(id);
                    }}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            </section>
            <AccountBalanceCard
              title="Баланс"
              balances={[[team.coinId, team.budget == null ? '—' : formatTeamBudget(team.budget)]]}
              refreshLabel="Обновить баланс команды"
              onRefresh={async () => (await detail.refetch()).isSuccess}
              topUpLabel="Пополнить баланс команды"
              onTopUp={isOwner ? () => setSource('PERSONAL') : undefined}
              onWithdraw={isOwner ? () => setSource('GROUP') : undefined}
            />
          </>
        )}
      </div>
      {team && canManageBudget && (
        <IconTabs
          variant="studio"
          label="Разделы команды"
          panelId="team-section"
          tabs={teamTabs}
          value={tab}
          onChange={(key) => navigate({ search: location.search, hash: key }, { replace: true })}
        />
      )}
      {team && (
        <div
          id="team-section"
          role={canManageBudget ? 'tabpanel' : undefined}
          aria-label={canManageBudget ? teamTabs.find((item) => item.key === tab)?.name : undefined}
        >
          {tab === 'members' && (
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
                      · {memberLimitLabel(person, team)}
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
          {tab === 'invitations' && (
            <TeamInvitations team={team} session={session} userId={userId} onEdit={setEditor} />
          )}
          {tab === 'actions' && isOwner && (
            <ActionJournal
              key={team.id}
              session={session}
              userId={userId}
              groupId={team.id}
              members={team.members ?? []}
            />
          )}
          {tab === 'statistics' && canManageBudget && (
            <PaymentStatistics key={team.id} team={team} userId={userId} />
          )}
          {tab === 'operations' && <BalanceHistory team={team} />}
        </div>
      )}
      {canDelete && deleteId === id && (
        <Modal
          title="Удалить команду?"
          className="account-form-dialog"
          closeDisabled={deletion.isPending}
          onClose={() => setDeleteId(undefined)}
        >
          <div className="file-form">
            <p>
              Участники потеряют доступ к команде «{team.name}». Восстановить команду после удаления нельзя.
            </p>
            {deletion.isError && (
              <p className="error" role="alert">
                {deletion.error.message}
              </p>
            )}
            <ModalFooter>
              <button
                type="button"
                className="button"
                disabled={deletion.isPending}
                onClick={() => setDeleteId(undefined)}
              >
                Отмена
              </button>
              <button
                type="button"
                className="button primary"
                disabled={deletion.isPending}
                onClick={() => deletion.mutate(id)}
              >
                Удалить
              </button>
            </ModalFooter>
          </div>
        </Modal>
      )}
      {source && isOwner && team && (
        <TeamTransfer
          key={team.id}
          source={source}
          team={team}
          userId={userId}
          session={session}
          onClose={() => setSource(undefined)}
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

function TeamInvitations({
  team,
  userId,
  session,
  onEdit,
}: {
  team: Team;
  userId: number;
  session: string;
  onEdit: (
    editor: Extract<Editor, { invitation: GroupInvitation }> | { kind: 'invite'; teamId: number },
  ) => void;
}) {
  const invitations = useQuery({
    queryKey: ['group-invitations', userId, team.id],
    queryFn: ({ signal }) => request<GroupInvitation[]>(`/group/${team.id}/invitation`, { signal }, session),
    retry: false,
  });
  return (
    <section className="account-card account-list-card">
      <header className="team-page-heading account-list-header">
        <SectionHeading>Приглашения</SectionHeading>
        <button
          type="button"
          className="icon-button"
          title="Пригласить по email"
          aria-label="Пригласить по email"
          onClick={() => onEdit({ kind: 'invite', teamId: team.id })}
        >
          <Plus size={16} />
        </button>
      </header>
      {invitations.isPending ? (
        <LoadingRows label="Загружаем приглашения…" />
      ) : invitations.isError ? (
        <div className="inline-error" role="alert">
          Не удалось загрузить приглашения.{' '}
          <button className="button" onClick={() => void invitations.refetch()}>
            Повторить
          </button>
        </div>
      ) : invitations.data.length ? (
        invitations.data.map((invitation) => (
          <div className="team-member" key={invitation.id}>
            <Mail className="user-avatar" aria-hidden="true" />
            <div>
              <strong>{invitation.email}</strong>
              <p className="small muted">
                {invitation.role === 'ADMIN' ? 'Администратор' : 'Участник'} ·{' '}
                {memberLimitLabel(invitation, team)}
              </p>
            </div>
            <div className="team-member-actions">
              <button
                type="button"
                className="icon-button"
                title="Изменить приглашение"
                aria-label={`Изменить приглашение: ${invitation.email}`}
                onClick={() => onEdit({ kind: 'editInvite', teamId: team.id, invitation })}
              >
                <Pencil size={16} />
              </button>
              <button
                type="button"
                className="icon-button"
                title="Отозвать приглашение"
                aria-label={`Отозвать приглашение: ${invitation.email}`}
                onClick={() => onEdit({ kind: 'revoke', teamId: team.id, invitation })}
              >
                <X size={16} />
              </button>
            </div>
          </div>
        ))
      ) : (
        <p className="muted">Нет ожидающих приглашений.</p>
      )}
    </section>
  );
}

function memberLimitLabel({ limit }: Pick<GroupMember, 'limit'>, team: Team) {
  return limit?.value == null
    ? 'Без лимита'
    : `${formatNumber(limit.value)} ${currencyLabel(team.coinId)} · ${groupLimitPeriods[limit.period ?? 'total']}`;
}

function TeamTransfer({
  source,
  team,
  userId,
  session,
  onClose,
}: {
  source: BudgetSource;
  team: Team;
  userId: number;
  session: string;
  onClose: () => void;
}) {
  const { balances } = useAuth();
  const { connected } = useRealtime();
  const cache = useQueryClient();
  const [amount, setAmount] = useState('');
  const minor = minorUnits(amount);
  const withdrawal = source === 'GROUP';
  const balance = balances[team.coinId] ?? '0';
  const [whole, fraction = ''] = (team.budget ?? '0').split('.');
  const available = withdrawal
    ? BigInt(whole.startsWith('-') ? '0' : whole + fraction.padEnd(2, '0').slice(0, 2))
    : BigInt(balance.split('.')[0] || '0');
  const key = `genfactory.group-transfer.${userId}.${team.id}.${team.coinId}.${minor}${withdrawal ? '.withdraw' : ''}`;
  const exceeds = minor !== undefined && BigInt(minor) > available && !sessionStorage.getItem(key);
  const unit = currencyLabel(team.coinId);
  const transfer = useMutation({
    retry: false,
    mutationFn: async () => {
      const pendingId = sessionStorage.getItem(key);
      const traceId = pendingId || crypto.randomUUID();
      sessionStorage.setItem(key, traceId);
      try {
        await request<void>(
          `/group/${team.id}/budget`,
          {
            method: 'POST',
            body: JSON.stringify({
              groupId: team.id,
              source,
              amount: amount.trim().replace(',', '.'),
              traceId,
            }),
            outcomeHint: 'Проверьте баланс команды перед повтором.',
          },
          session,
        );
      } catch (error) {
        if (
          !pendingId &&
          error instanceof ApiError &&
          error.status >= 400 &&
          error.status < 500 &&
          error.status !== 408
        )
          sessionStorage.removeItem(key);
        throw error;
      }
      sessionStorage.removeItem(key);
    },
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
      showNotification(
        `На ${withdrawal ? 'личный счёт' : 'счёт команды'} переведено ${formatBalance(minor, team.coinId)} ${unit}`,
      );
      onClose();
    },
  });
  const valid = !!minor && !exceeds && !transfer.isPending;
  return (
    <Modal
      title={withdrawal ? 'Вывести с баланса команды' : 'Пополнить баланс команды'}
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
          {withdrawal
            ? `Со счёта команды «${team.name}» на ваш личный счёт.`
            : `С вашего счёта на счёт команды «${team.name}».`}{' '}
          Доступно {formatBalance(available.toString(), team.coinId)} {unit}.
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
              transfer.reset();
            }}
          />
        </label>
        {exceeds && (
          <p className="inline-error" role="alert">
            {withdrawal ? 'Недостаточно средств на счёте команды.' : 'Недостаточно средств на личном счёте.'}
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
  const initialSettings = editor.kind === 'editInvite' ? editor.invitation : member;
  const [role, setRole] = useState<string>(initialSettings?.role ?? 'MEMBER');
  const [limit, setLimit] = useState(initialSettings?.limit?.value ?? '');
  const [period, setPeriod] = useState<string>(initialSettings?.limit?.period ?? 'total');
  const naming = editor.kind === 'create' || editor.kind === 'rename';
  const adding = editor.kind === 'add';
  const inviting = editor.kind === 'invite';
  const revoking = editor.kind === 'revoke';
  const removing = editor.kind === 'remove';
  const duplicate = adding && person !== undefined && team?.members?.some((item) => item.userId === person);
  const amount = limit.trim().replace(',', '.');
  const editingInvite = editor.kind === 'editInvite';
  const roleChanged = role !== initialSettings?.role;
  const limitChanged =
    amount !== (initialSettings?.limit?.value ?? '') ||
    (!!amount && period !== (initialSettings?.limit?.period ?? 'total'));
  const valid = naming
    ? name.trim().length >= 3
    : revoking ||
      removing ||
      ((!editingInvite || roleChanged || limitChanged) &&
        (!inviting || !!input.trim()) &&
        (!adding || person !== undefined) &&
        !duplicate &&
        (!amount || /^\d+(?:\.\d+)?$/.test(amount)));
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
      const spendingLimit = amount
        ? { value: amount, period: period === 'total' ? undefined : period }
        : null;
      const settings = {
        role: !editingInvite || roleChanged ? role : undefined,
        limit: !editingInvite || limitChanged ? spendingLimit : undefined,
      };
      if ('invitation' in editor) {
        await request(
          `/group/${editor.teamId}/invitation/${editor.invitation.id}`,
          revoking ? { method: 'DELETE' } : { method: 'PUT', body: JSON.stringify(settings) },
          session,
        );
        return;
      }
      const path = inviting
        ? `/group/${team!.id}/invitation`
        : adding
          ? `/group/${team!.id}/member`
          : `/group/member/${member!.id}`;
      await request(
        path,
        {
          method: removing ? 'DELETE' : adding || inviting ? 'POST' : 'PUT',
          body: removing
            ? undefined
            : JSON.stringify({
                email: inviting ? input.trim() : undefined,
                userId: adding ? person : undefined,
                ...settings,
              }),
        },
        session,
      );
    },
    onSuccess: async (id) => {
      if (!connected && (inviting || 'invitation' in editor)) {
        await cache.invalidateQueries({ queryKey: ['group-invitations', userId, team!.id] });
      }
      if (!('invitation' in editor) && (!connected || (team && team.member?.userId !== userId))) {
        await Promise.all([
          cache.invalidateQueries({ queryKey: ['groups', userId], exact: true }),
          team && cache.invalidateQueries({ queryKey: ['groups', userId, team.id], exact: true }),
        ]);
      }
      const message = {
        invite: 'Приглашение создано',
        editInvite: 'Приглашение изменено',
        revoke: 'Приглашение отозвано',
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
    invite: 'Пригласить по email',
    editInvite: 'Изменить приглашение',
    revoke: 'Отозвать приглашение?',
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
        ) : editor.kind === 'revoke' ? (
          <p>{editor.invitation.email}</p>
        ) : removing ? (
          <p>
            {memberName(member!)} потеряет доступ к командным файлам и бюджету команды «{team?.name}».
          </p>
        ) : (
          <>
            {inviting ? (
              <label className="setting-field">
                <span>Email</span>
                <input
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                />
              </label>
            ) : adding ? (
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
              <strong>{editor.kind === 'editInvite' ? editor.invitation.email : memberName(member!)}</strong>
            )}
            <label className="setting-field">
              <span>Роль</span>
              <SelectControl value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="MEMBER">Участник</option>
                <option value="ADMIN">Администратор</option>
              </SelectControl>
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
            {revoking
              ? 'Отозвать'
              : inviting
                ? 'Пригласить'
                : removing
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
