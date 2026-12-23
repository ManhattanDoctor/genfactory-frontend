import { ResourceType, ResourceScope } from '../../../.gnosis-client/Permission';
import { useQuery } from '@tanstack/react-query';
import type { IGroupGetDtoResponse } from '../../../.gnosis-client/api/group';
import { GroupSearch } from '../../components/GroupSearch';
import { UserSearch } from '../../components/UserSearch';
import { MemberSearch } from '../account/MemberSearch';
import { useAuth } from '../auth/AuthProvider';
import { request } from '../../lib/api';

type Selection = { input: string; id?: number };
export interface AccountTarget {
  group?: Selection;
  user?: Selection;
}

function selected(id: number, name: string): Selection {
  return { id, input: name + ' · № ' + id };
}

function manual(input: string): Selection {
  const id = Number(input);
  return { input, id: /^[1-9]\d*$/.test(input.trim()) && Number.isSafeInteger(id) ? id : undefined };
}

export function AccountTargetFields({
  session,
  value,
  onChange,
  scope,
  disabled = false,
  history = false,
}: {
  session: string;
  value: AccountTarget;
  onChange: (value: AccountTarget) => void;
  scope?: number;
  disabled?: boolean;
  history?: boolean;
}) {
  const { canViewStatistics, hasPermission } = useAuth();
  const filter = scope === undefined;
  const prefix = history ? 'operation' : filter ? 'rule-filter' : 'pricing';
  const groupId = value.group?.id;
  const member = scope === 3 || (!history && filter && !!groupId);
  const canList = member && hasPermission(ResourceType.GROUP, ResourceScope.READ) && !disabled;
  const team = useQuery({
    queryKey: ['pricing-team', session, groupId],
    queryFn: ({ signal }) => request<IGroupGetDtoResponse>(`/group/${groupId}`, { signal }, session),
    enabled: canList && !!groupId,
    retry: false,
  });
  function changeGroup(group: Selection) {
    onChange({ group, user: member || (!history && filter && group.id) ? undefined : value.user });
  }
  const group = {
    id: prefix + '-group',
    input: value.group?.input ?? '',
    pending: disabled,
    onChange: (input: string) => changeGroup(canViewStatistics ? { input } : manual(input)),
  };
  const user = {
    id: prefix + '-user',
    input: value.user?.input ?? '',
    pending: disabled || (member && !groupId),
    onChange: (input: string) => onChange({ ...value, user: { input } }),
  };
  const chooseUser = (id: number, name: string) => onChange({ ...value, user: selected(id, name) });
  return (
    <>
      {(filter || scope >= 2) && (
        <div className="setting-field">
          <label htmlFor={group.id}>{canViewStatistics ? 'Команда' : 'Номер команды'}</label>
          {canViewStatistics && !disabled ? (
            <GroupSearch
              {...group}
              session={session}
              lookup={!!groupId}
              onChoose={(item) => changeGroup(selected(item.id, item.name))}
            />
          ) : (
            <input
              id={group.id}
              disabled={disabled}
              inputMode="numeric"
              value={group.input}
              onChange={(e) => group.onChange(e.target.value)}
            />
          )}
        </div>
      )}
      {(filter || scope % 2 === 1) && (
        <div className="setting-field">
          <label htmlFor={user.id}>
            {member
              ? 'Участник команды'
              : hasPermission(ResourceType.USER, ResourceScope.SEARCH)
                ? 'Пользователь'
                : 'Номер пользователя'}
          </label>
          {canList ? (
            <>
              <MemberSearch
                {...user}
                members={team.data?.members ?? []}
                pending={!team.isSuccess || !groupId}
                label="Участники команды"
                lookup={!!value.user?.id}
                onChoose={(item) => chooseUser(item.id, item.name)}
              />
              {!groupId ? (
                <p className="form-description">Сначала выберите команду.</p>
              ) : team.isError ? (
                <p role="alert" className="error">
                  Не удалось загрузить участников.
                </p>
              ) : team.isPending ? (
                <p className="form-description">Загружаем участников…</p>
              ) : (
                !team.data.members?.length && <p className="form-description">Нет доступных участников.</p>
              )}
            </>
          ) : !member && !disabled && hasPermission(ResourceType.USER, ResourceScope.SEARCH) ? (
            <UserSearch
              {...user}
              session={session}
              lookup={!!value.user?.id}
              onChoose={(item) =>
                chooseUser(item.id, item.preferences?.name || item.preferences?.email || item.login)
              }
            />
          ) : (
            <input
              id={user.id}
              inputMode="numeric"
              placeholder="ID пользователя"
              disabled={user.pending}
              value={user.input}
              onChange={(e) => onChange({ ...value, user: manual(e.target.value) })}
            />
          )}
        </div>
      )}
    </>
  );
}
