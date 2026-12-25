import { ResourceType, ResourceScope } from '../../../.gnosis-client/Permission';
import { BalanceRate } from '../../components/BalanceRate';
import { LoadError } from '../../components/LoadError';
import { PaymentStatistics } from './PaymentStatistics';
import { ChartColumn } from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { DeferredPaymentDialog } from './DeferredPaymentDialog';
import { AccountBalanceCard } from './AccountBalanceCard';
import { SectionHeading } from '../../components/SectionHeading';
import { AccountTeams } from './AccountTeams';
import type { ReactElement } from 'react';
import './account.css';
import { BalanceHistory } from './BalanceHistory';
import { creditsBuyParam } from '../../lib/topUp';
import { formatBalance } from '../../lib/money';
import { useState } from 'react';
import { LogOut, Users, ReceiptText } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { Modal, ModalFooter } from '../../components/Modal';
import { IconTabs } from '../../components/IconTabs';

const accountTabs = [
  { key: 'balance-history', name: 'Операции', icon: <ReceiptText aria-hidden /> },
  { key: 'statistics', name: 'Аналитика', icon: <ChartColumn aria-hidden /> },
  { key: 'teams', name: 'Команды', icon: <Users aria-hidden /> },
] as const;

export function Account(): ReactElement {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const canCreate = auth.hasPermission(ResourceType.GROUP, ResourceScope.ADD);
  const showTeams = !!(
    auth.user &&
    auth.session &&
    (canCreate || auth.groups.data?.length || auth.groups.isError)
  );
  const tabs = accountTabs.filter((item) => item.key !== 'teams' || showTeams);
  const tab =
    location.hash === '#statistics'
      ? 'statistics'
      : showTeams && location.hash === '#teams'
        ? 'teams'
        : 'balance-history';
  const [error, setError] = useState('');
  const [topup, setTopup] = useState(false);
  const [search] = useSearchParams();
  const creditsBuy = search.has(creditsBuyParam);
  const returnedId = search.get('payment');
  const [confirmLogout, setConfirmLogout] = useState(false);
  return (
    <div className="page-content page-enter account-page">
      {auth.error && (
        <div className="account-card">
          <LoadError
            title="Не удалось загрузить данные аккаунта"
            onRetry={auth.refresh}
            disabled={auth.loading}
          />
        </div>
      )}
      {auth.user && (
        <div className="account-grid">
          <section className="account-card profile-card">
            <div className="profile-row">
              <div className="avatar">
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <circle cx="12" cy="9" r="3.2" />
                  <path d="M5.5 19a6.5 6.5 0 0 1 13 0" />
                </svg>
              </div>
              <div>
                <SectionHeading primary>{auth.user.preferences?.name || 'Ваш аккаунт'}</SectionHeading>
                <p className="muted">{auth.user.preferences?.email || `Аккаунт № ${auth.user.id}`}</p>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Выйти из аккаунта"
                title="Выйти из аккаунта"
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  setConfirmLogout(true);
                }}
              >
                <LogOut size={16} aria-hidden="true" />
              </button>
            </div>
            <p className="gf-hint">
              Привет! В этом разделе отображается основная информация по вашему профилю.
              <br />
              Почта команды поддержки: <a href="mailto:support@genfactory.ru">support@genfactory.ru</a>
            </p>
          </section>
          <AccountBalanceCard
            title="Баланс"
            balances={
              Object.entries(auth.balances).length
                ? Object.entries(auth.balances).map(([currency, value]) => [
                    currency,
                    formatBalance(value, currency),
                  ])
                : [['RUB', formatBalance('0', 'RUB')]]
            }
            topUpLabel="Пополнить баланс"
            onTopUp={() => {
              setTopup(true);
            }}
            onRefresh={auth.refresh}
          >
            <BalanceRate /> Списания происходят только за использование инструментов для реализации генераций.
            Для пополнения нажмите кнопку «+».
          </AccountBalanceCard>
        </div>
      )}
      {auth.user && (
        <IconTabs
          variant="studio"
          label="Разделы аккаунта"
          tabs={tabs}
          value={tab}
          panelId="account-section"
          onChange={(key) => navigate({ search: location.search, hash: key }, { replace: true })}
        />
      )}
      <div
        id="account-section"
        role={auth.user ? 'tabpanel' : undefined}
        aria-label={auth.user ? tabs.find((item) => item.key === tab)?.name : undefined}
      >
        {tab === 'teams' && auth.user && auth.session ? (
          <AccountTeams
            key={auth.session}
            userId={auth.user.id}
            session={auth.session}
            canCreate={canCreate}
          />
        ) : tab === 'statistics' && auth.user ? (
          <PaymentStatistics key={auth.user.id} userId={auth.user.id} />
        ) : (
          <BalanceHistory />
        )}
      </div>
      {(topup || creditsBuy || returnedId) && auth.user && auth.session && (
        <DeferredPaymentDialog
          key={auth.user.id + ':' + (returnedId ?? '')}
          userId={auth.user.id}
          session={auth.session}
          returnedId={returnedId}
          onClose={() => {
            setTopup(false);
            if (!creditsBuy && !returnedId) return;
            const params = new URLSearchParams(search);
            params.delete(creditsBuyParam);
            params.delete('payment');
            navigate({ search: params.toString(), hash: location.hash }, { replace: true });
          }}
        />
      )}
      {confirmLogout && auth.user && (
        <Modal title="Выйти из аккаунта?" onClose={() => setConfirmLogout(false)}>
          <ModalFooter className="modal-actions">
            <button className="button" onClick={() => setConfirmLogout(false)}>
              Отмена
            </button>
            <button
              className="button primary"
              onClick={() => {
                setConfirmLogout(false);
                void auth
                  .signOut()
                  .catch(() =>
                    setError(
                      'Вы вышли из студии, но завершить единый вход не удалось. Сервер временно недоступен.',
                    ),
                  );
              }}
            >
              Выйти
            </button>
          </ModalFooter>
        </Modal>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}
