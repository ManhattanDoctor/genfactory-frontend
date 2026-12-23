import { BadgePercent, Coins, Wallet } from 'lucide-react';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ResourceScope, ResourceType } from '../../../.gnosis-client/Permission';
import { IconTabs } from '../../components/IconTabs';
import { useAuth } from '../auth/AuthProvider';
import AdminCredits from './AdminCredits';
import AdminPricing from './AdminPricing';
import { CoinRatePanel } from './CoinRatePanel';
import { GenfactoryClient } from './GenfactoryClient';
import '../account/account.css';
import './admin.css';

const financeTabs = [
  { key: 'pricing', name: 'Ценообразование', icon: <BadgePercent aria-hidden /> },
  { key: 'rates', name: 'Курсы валют', icon: <Coins aria-hidden /> },
  { key: 'credits', name: 'Выдача кредитов', icon: <Wallet aria-hidden /> },
] as const;

export default function AdminFinance({ session }: { session: string }) {
  const { financeAccess, hasPermission } = useAuth();
  const [params, setParams] = useSearchParams();
  const client = useMemo(() => new GenfactoryClient(session, location.origin), [session]);
  const tabs = financeTabs.filter(({ key }) => financeAccess[key]);
  const tab = tabs.find((item) => item.key === params.get('tab')) ?? tabs[0];
  if (!tab) return null;
  return (
    <div className="page-content page-enter account-page">
      <IconTabs
        variant="studio"
        label="Разделы финансов"
        tabs={tabs}
        value={tab.key}
        panelId="admin-finance"
        onChange={(key) => {
          if (key !== tab.key) setParams({ tab: key });
        }}
      />
      <div
        id="admin-finance"
        role="tabpanel"
        aria-label={tab.name}
        className={tab.key === 'credits' ? 'credit-admin' : 'credit-admin pricing-admin'}
      >
        {tab.key === 'pricing' && <AdminPricing client={client} session={session} />}
        {tab.key === 'rates' && (
          <CoinRatePanel
            session={session}
            client={client}
            canAdd={hasPermission(ResourceType.COIN_RATE, ResourceScope.ADD)}
          />
        )}
        {tab.key === 'credits' && <AdminCredits client={client} session={session} />}
      </div>
    </div>
  );
}
