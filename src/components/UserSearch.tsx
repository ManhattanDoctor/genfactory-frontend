import { useSearchOptions } from './useSearchOptions';
import { UserAvatar } from './UserAvatar';
import { SearchControl, type SearchFieldProps } from './SearchControl';
import type { User } from '../../.gnosis-client/user';

export function UserSearch({
  session,
  lookup,
  ...field
}: SearchFieldProps<User> & { session: string; lookup: boolean }) {
  const search = useSearchOptions<User>(session, '/userSearch', field.input, lookup);
  return (
    <SearchControl
      {...field}
      {...search}
      placeholder="Имя, email, телефон или ID"
      listLabel="Найденные пользователи"
      icon={(user) => <UserAvatar src={user.preferences?.picture} />}
      label={(user) => user.preferences?.name || user.login || user.preferences?.email || 'Пользователь'}
    />
  );
}
