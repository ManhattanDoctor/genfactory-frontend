import type { GroupMember } from '../../../.gnosis-client/group/GroupMember';

export function memberName(member: Pick<GroupMember, 'userId' | 'user'>) {
  return member.user?.preferences?.name || member.user?.login || `Пользователь № ${member.userId}`;
}
