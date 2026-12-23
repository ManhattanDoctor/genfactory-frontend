import type { GroupMember } from '../../../.gnosis-client/group/GroupMember';
import { SearchControl, type SearchFieldProps } from '../../components/SearchControl';
import { UserAvatar } from '../../components/UserAvatar';
import { memberName } from './memberName';

interface MemberOption {
  id: number;
  name: string;
  picture?: string;
}

export function MemberSearch({
  members,
  label,
  lookup,
  allowOtherId = false,
  ...field
}: SearchFieldProps<MemberOption> & {
  members?: GroupMember[];
  label: string;
  lookup: boolean;
  allowOtherId?: boolean;
}) {
  const term = field.input.trim().toLocaleLowerCase();
  const options =
    !term || lookup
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
    allowOtherId &&
    /^[1-9]\d*$/.test(term) &&
    Number.isSafeInteger(Number(term)) &&
    !options.some((item) => item.id === Number(term))
  ) {
    options.push({ id: Number(term), name: 'Пользователь', picture: undefined });
  }
  return (
    <SearchControl
      {...field}
      listLabel={label}
      placeholder={members ? 'Имя, email или ID' : 'ID пользователя'}
      options={options}
      label={(item) => item.name}
      icon={(item) => <UserAvatar src={item.picture} />}
    />
  );
}
