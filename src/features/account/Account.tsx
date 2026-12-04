import { useSearchParams } from 'react-router-dom';
import { PaymentDialog } from './PaymentDialog';
import { AccountBalanceCard } from './AccountBalanceCard';
import { SectionHeading } from '../../components/SectionHeading';
import { showNotification } from '../../components/Notification';
import { AccountTeams } from './AccountTeams';
import type { ReactElement } from 'react';
import './account.css';
import { BalanceHistory } from './BalanceHistory';
import { formatBalance } from '../../lib/money';
import { useState } from 'react';
import { RefreshCw, LogOut } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { Modal, ModalFooter } from '../../components/Modal';
export function Account(): ReactElement {
  const auth = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [topup, setTopup] = useState(false);
  const [search, setSearch] = useSearchParams();
  const returnedId = search.get('payment');
  const [confirmLogout, setConfirmLogout] = useState(false);
  return (
    <div className="page-content page-enter account-page">
      {auth.error && (
        <div className="account-card" role="alert">
          <p>Не удалось загрузить данные аккаунта.</p>
          <button className="button" onClick={auth.refresh} disabled={auth.loading}>
            <RefreshCw size={16} /> Повторить
          </button>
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
            <p className="gf-hint">GF - единицы студии. Стоимость кадра и ролика видна до отправки.</p>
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
            refresh={
              <button
                type="button"
                className="icon-button"
                aria-label="Обновить баланс"
                title="Обновить баланс"
                disabled={refreshing}
                aria-busy={refreshing}
                onClick={async () => {
                  setRefreshing(true);
                  try {
                    showNotification(
                      (await auth.refresh()) ? 'Баланс обновлён' : 'Не удалось обновить баланс',
                    );
                  } catch {
                    showNotification('Не удалось обновить баланс');
                  } finally {
                    setRefreshing(false);
                  }
                }}
              >
                <RefreshCw size={16} className={refreshing ? 'spin' : undefined} aria-hidden="true" />
              </button>
            }
          >
            Списания - только за успешные генерации. Пополнить можно кнопкой «+».
          </AccountBalanceCard>
        </div>
      )}
      {auth.user && auth.session && (
        <AccountTeams key={auth.session} userId={auth.user.id} session={auth.session} />
      )}
      <BalanceHistory />
      {(topup || returnedId) && auth.user && auth.session && (
        <PaymentDialog
          key={auth.user.id}
          userId={auth.user.id}
          session={auth.session}
          returnedId={returnedId}
          onClose={() => {
            setTopup(false);
            if (returnedId)
              setSearch(
                (params) => {
                  params.delete('payment');
                  return params;
                },
                { replace: true },
              );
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
