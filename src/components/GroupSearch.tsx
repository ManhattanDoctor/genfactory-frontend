import { Users } from 'lucide-react';
import type { StatisticsGroup } from '../../.gnosis-client/api/payment';
import { SearchControl, type SearchFieldProps } from './SearchControl';
import { useSearchOptions } from './useSearchOptions';

export function GroupSearch({
  session,
  lookup,
  ...field
}: SearchFieldProps<StatisticsGroup> & { session: string; lookup: boolean }) {
  const search = useSearchOptions<StatisticsGroup>(
    session,
    '/management/paymentTransaction/statistics/groups',
    field.input,
    lookup,
  );
  return (
    <SearchControl
      {...field}
      {...search}
      placeholder="Название команды или ID"
      listLabel="Найденные команды"
      label={(group) => group.name}
      icon={() => <Users size={18} aria-hidden="true" />}
    />
  );
}
