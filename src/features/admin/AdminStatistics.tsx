import { ResourceType, ResourceScope } from '../../../.gnosis-client/Permission';
import { ChartColumn, ReceiptText, Layers } from 'lucide-react';
import { IconTabs } from '../../components/IconTabs';
import { AdminGenerations } from './AdminGenerations';
import { AdminOperations } from './AdminOperations';
import { NotificationDetails } from './NotificationDetails';
import { useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { SelectControl } from '../../components/SelectControl';
import { GroupSearch } from '../../components/GroupSearch';
import { UserSearch } from '../../components/UserSearch';
import { useAuth } from '../auth/AuthProvider';
import { PaymentStatistics } from '../account/PaymentStatistics';
import '../account/account.css';

type Report = 'all' | 'user' | 'group';

export default function AdminStatistics({ session, userId }: { session: string; userId: number }) {
  const [params] = useSearchParams();
  const id = params.get('notification');
  if (id !== null) return <NotificationDetails id={id} session={session} />;
  return <Statistics key={session} session={session} userId={userId} />;
}

function Statistics({ session, userId }: { session: string; userId: number }) {
  const { hasPermission } = useAuth();
  const [params, setParams] = useSearchParams();
  const tabs = [
    { key: 'statistics', name: 'Статистика', icon: <ChartColumn aria-hidden /> },
    { key: 'operations', name: 'Операции', icon: <ReceiptText aria-hidden /> },
    { key: 'generations', name: 'Генерации', icon: <Layers aria-hidden /> },
  ] as const;
  const tab = tabs.find((item) => item.key === params.get('tab'))?.key ?? 'statistics';
  const [report, setReport] = useState<Report>('all');
  const [input, setInput] = useState('');
  const [selectedUser, setSelectedUser] = useState<number>();
  const [groupInput, setGroupInput] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<number>();
  const prompt =
    report === 'user' && selectedUser === undefined
      ? 'Выберите пользователя.'
      : report === 'group' && selectedGroup === undefined
        ? 'Выберите команду.'
        : undefined;
  return (
    <div className="page-content page-enter account-page admin-statistics">
      <IconTabs
        variant="studio"
        label="Разделы аналитики"
        tabs={tabs}
        value={tab}
        panelId="admin-report"
        onChange={(key) => {
          if (key !== tab) setParams(key === 'statistics' ? {} : { tab: key });
        }}
      />
      <div id="admin-report" role="tabpanel" aria-label={tabs.find((item) => item.key === tab)?.name}>
        {tab === 'generations' ? (
          <AdminGenerations session={session} />
        ) : tab === 'operations' ? (
          <AdminOperations
            session={session}
            initialUser={report === 'user' && selectedUser ? { id: selectedUser, input } : undefined}
            initialGroup={
              report === 'group' && selectedGroup ? { id: selectedGroup, input: groupInput } : undefined
            }
          />
        ) : (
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
                    <GroupSearch
                      id="statistics-group"
                      input={groupInput}
                      pending={false}
                      session={session}
                      lookup={selectedGroup !== undefined}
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
                  {hasPermission(ResourceType.USER, ResourceScope.SEARCH) && (
                    <option value="user">По пользователю</option>
                  )}
                  <option value="group">По команде</option>
                </SelectControl>
              </>
            }
          />
        )}
      </div>
    </div>
  );
}
