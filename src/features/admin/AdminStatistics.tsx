import { NotificationDetails } from './NotificationDetails';
import { useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { useSearchOptions } from '../../components/useSearchOptions';
import type { StatisticsGroup } from '../../../.gnosis-client/api/payment';
import { SelectControl } from '../../components/SelectControl';
import { Users } from 'lucide-react';
import { SearchControl } from '../../components/SearchControl';
import { UserSearch } from '../../components/UserSearch';
import { useAuth } from '../auth/AuthProvider';
import { PaymentStatistics } from '../account/PaymentStatistics';
import '../account/account.css';

type Report = 'all' | 'user' | 'group';

export default function AdminStatistics({ session, userId }: { session: string; userId: number }) {
  const [params] = useSearchParams();
  const id = params.get('notification');
  if (id !== null) return <NotificationDetails id={id} session={session} />;
  return <Statistics session={session} userId={userId} />;
}

function Statistics({ session, userId }: { session: string; userId: number }) {
  const { hasPermission } = useAuth();
  const [report, setReport] = useState<Report>('all');
  const [input, setInput] = useState('');
  const [selectedUser, setSelectedUser] = useState<number>();
  const [groupInput, setGroupInput] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<number>();
  const groups = useSearchOptions<StatisticsGroup>(
    session,
    '/management/paymentTransaction/statistics/groups',
    groupInput,
    report !== 'group' || selectedGroup !== undefined,
  );
  const prompt =
    report === 'user' && selectedUser === undefined
      ? 'Выберите пользователя.'
      : report === 'group' && selectedGroup === undefined
        ? 'Выберите команду.'
        : undefined;
  return (
    <div className="page-content page-enter account-page admin-statistics">
      <PaymentStatistics
        userId={userId}
        management={{
          session,
          userId: report === 'user' ? selectedUser : undefined,
          groupId: report === 'group' ? selectedGroup : undefined,
          prompt,
        }}
        filters={
          <>
            {report === 'user' && (
              <>
                <label className="sr-only" htmlFor="statistics-user">
                  Пользователь
                </label>
                <UserSearch
                  id="statistics-user"
                  input={input}
                  session={session}
                  pending={false}
                  lookup={selectedUser !== undefined}
                  onChoose={(user) => {
                    setSelectedUser(user.id);
                    setInput(
                      `${user.preferences?.name || user.preferences?.email || user.login} · № ${user.id}`,
                    );
                  }}
                  onChange={(value) => {
                    setInput(value);
                    setSelectedUser(undefined);
                  }}
                />
              </>
            )}
            {report === 'group' && (
              <>
                <label className="sr-only" htmlFor="statistics-group">
                  Команда
                </label>
                <SearchControl
                  id="statistics-group"
                  input={groupInput}
                  pending={false}
                  placeholder="Название команды или ID"
                  listLabel="Найденные команды"
                  {...groups}
                  label={(group) => group.name}
                  icon={() => <Users size={18} aria-hidden="true" />}
                  onChange={(value) => {
                    setGroupInput(value);
                    setSelectedGroup(undefined);
                  }}
                  onChoose={(group) => {
                    setSelectedGroup(group.id);
                    setGroupInput(`${group.name} · № ${group.id}`);
                  }}
                />
              </>
            )}
            <SelectControl
              aria-label="Вид отчёта"
              value={report}
              onChange={(e) => setReport(e.target.value as Report)}
            >
              <option value="all">Общий</option>
              {hasPermission('user', 'search') && <option value="user">По пользователю</option>}
              <option value="group">По команде</option>
            </SelectControl>
          </>
        }
      />
    </div>
  );
}
