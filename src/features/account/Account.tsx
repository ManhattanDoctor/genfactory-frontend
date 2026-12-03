import { SectionHeading } from '../../components/SectionHeading';
import { showNotification } from '../../components/Notification';
import { AccountTeams } from './AccountTeams';
import type { ReactElement } from 'react';
import './account.css';
import { BalanceHistory } from './BalanceHistory';
import { formatBalance, currencyLabel, topUpAmounts } from '../../lib/money';
import { useState } from 'react';
import { Plus, RefreshCw, LogOut } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { Modal, ModalFooter } from '../../components/Modal';
export function Account(): ReactElement {
  const auth = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [topup, setTopup] = useState(false);
  const [amount, setAmount] = useState('500');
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
          <section className="account-card balance-card">
            <div className="balance-head">
              <div className="balance-label-row">
                <span className="wallet-ico" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <rect x="3" y="6" width="18" height="13" rx="2" />
                    <path d="M3 10h18" />
                    <circle cx="16.5" cy="14.5" r="1.2" />
                  </svg>
                </span>
                <SectionHeading primary>Баланс</SectionHeading>
              </div>
              <div className="account-balance-actions">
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
                <button
                  type="button"
                  className="btn-plus"
                  onClick={(event) => {
                    event.currentTarget.focus({ preventScroll: true });
                    setAmount('500');
                    setTopup(true);
                  }}
                  aria-label="Пополнить баланс"
                  title="Пополнить баланс"
                >
                  <Plus aria-hidden="true" />
                </button>
              </div>
            </div>
            {Object.entries(auth.balances).length ? (
              Object.entries(auth.balances).map(([currency, amount]) => (
                <div className="balance-row" key={currency}>
                  <strong>{formatBalance(amount, currency)}</strong>
                  <span>{currencyLabel(currency)}</span>
                </div>
              ))
            ) : (
              <div className="balance-row">
                <strong>{formatBalance('0', 'RUB')}</strong>
                <span>{currencyLabel('RUB')}</span>
              </div>
            )}
            <p className="muted">Списания - только за успешные генерации. Пополнить можно кнопкой «+».</p>
          </section>
        </div>
      )}
      {auth.user && auth.session && (
        <AccountTeams key={auth.session} userId={auth.user.id} session={auth.session} />
      )}
      <BalanceHistory />
      {topup && auth.user && (
        <Modal title="Пополнить баланс" className="account-form-dialog" onClose={() => setTopup(false)}>
          <div className="file-form">
            <p className="form-description">
              Сумма зачислится на баланс после оплаты. Списания - только за успешные генерации.
            </p>
            <div className="amount-presets" role="group" aria-label="Быстрый выбор суммы">
              {topUpAmounts.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={String(value) === amount}
                  onClick={() => setAmount(String(value))}
                >
                  {value.toLocaleString('ru-RU')} GF
                </button>
              ))}
            </div>
            <label className="setting-field">
              <span>Сумма, GF</span>
              <input
                type="number"
                min="100"
                inputMode="numeric"
                step="100"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
          </div>
          <ModalFooter>
            <button className="button" onClick={() => setTopup(false)}>
              Отмена
            </button>
            <button className="button primary" aria-description="Онлайн-пополнение пока недоступно" disabled>
              Оплатить через ЮKassa
            </button>
          </ModalFooter>
        </Modal>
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
