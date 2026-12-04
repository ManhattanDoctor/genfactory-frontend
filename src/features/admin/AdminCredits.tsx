import { SectionHeading } from '../../components/SectionHeading';
import { showNotification } from '../../components/Notification';
import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { CoinId } from '../../../.gnosis-client/coin/CoinId';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { Modal, ModalFooter } from '../../components/Modal';
import { formatBalance, minorUnits } from '../../lib/money';
import { GenfactoryClient } from './GenfactoryClient';
import { UserSearch } from '../../components/UserSearch';
import './admin.css';

export default function AdminCredits({ session }: { session: string }) {
  const client = useMemo(() => new GenfactoryClient(session, location.origin), [session]);
  const cache = useQueryClient();
  const [input, setInput] = useState('');
  const [lookup, setLookup] = useState('');
  const [amount, setAmount] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const [notice, setNotice] = useState('');
  const [uncertain, setUncertain] = useState(false);
  function choose(value: string) {
    setInput(value);
    setLookup(value);
    setAmount('');
    setNotice('');
    setUncertain(false);
    if (value === lookup) void recipient.refetch();
  }
  const minor = minorUnits(amount);
  const recipient = useQuery({
    queryKey: ['credit-recipient', session, lookup],
    enabled: !!lookup,
    retry: false,
    queryFn: async () => {
      const user = await client.managementUserGet(encodeURIComponent(lookup));
      const coins = await client.coinAccountsGet(user.id);
      return { id: user.id, login: user.login, balance: coins.RUB || '0' };
    },
  });
  const user = recipient.data;
  async function grant() {
    if (!user || !minor || submitting.current || uncertain) return;
    submitting.current = true;
    setPending(true);
    try {
      await client.coinBalanceEdit({ userId: user.id, coinId: CoinId.RUB, amount: minor });
      setAmount('');
      showNotification('Начислено ' + formatBalance(minor, 'RUB') + ' GF пользователю ' + user.login + '.');
      void cache.invalidateQueries({ queryKey: ['account', session] });
      void cache.invalidateQueries({ queryKey: ['transactions'] });
      await recipient.refetch();
    } catch {
      setUncertain(true);
      setNotice('Начисление не подтверждено. Проверьте баланс и историю операций перед повтором.');
    } finally {
      submitting.current = false;
      setConfirming(false);
      setPending(false);
    }
  }
  return (
    <section className="template-admin credit-admin">
      <header className="template-admin-head">
        <h1>Выдача кредитов</h1>
      </header>
      <form
        className="template-panel"
        onSubmit={(e) => {
          e.preventDefault();
          const value = input.trim();
          if (!value || value === '.' || value === '..') return;
          choose(value);
        }}
      >
        <label htmlFor="credit-user">Получатель кредитов</label>
        <div className="credit-field-row">
          <UserSearch
            id="credit-user"
            session={session}
            input={input}
            lookup={!!lookup}
            pending={pending}
            onChoose={(match) => choose(String(match.id))}
            onChange={(value) => {
              setInput(value);
              setLookup('');
              setNotice('');
              setAmount('');
            }}
          />
          <button className="button" disabled={pending || !input.trim() || recipient.isFetching}>
            <Search size={16} />
            Найти
          </button>
        </div>
      </form>
      {lookup && recipient.isPending && (
        <div className="empty-state">
          <LoadingIndicator label="Загружаем пользователя и баланс" />
        </div>
      )}
      {recipient.isError && (
        <p className="error" role="alert">
          {Number((recipient.error as { code?: number }).code) === 404
            ? 'Пользователь не найден.'
            : 'Не удалось получить пользователя или его баланс.'}
        </p>
      )}
      {user && !recipient.isError && (
        <form
          className="template-panel"
          onSubmit={(e) => {
            e.preventDefault();
            if (minor && !uncertain && !pending) setConfirming(true);
          }}
        >
          <header className="credit-recipient">
            <div>
              <SectionHeading primary>{user.login}</SectionHeading>
              <small>ID {user.id}</small>
            </div>
            <div className="credit-balance">
              <span>Текущий баланс</span>
              <strong>{formatBalance(user.balance, 'RUB')} GF</strong>
            </div>
          </header>
          <label htmlFor="credit-amount">Сумма начисления, GF</label>
          <div className="credit-field-row">
            <input
              id="credit-amount"
              value={amount}
              maxLength={20}
              inputMode="decimal"
              placeholder="0,00"
              disabled={pending || uncertain}
              onChange={(e) => setAmount(e.target.value)}
            />
            <button
              className="button primary"
              disabled={!minor || pending || uncertain || recipient.isFetching}
            >
              Начислить
            </button>
          </div>
          {amount && !minor && (
            <p className="error">Введите положительную сумму, до двух знаков после запятой.</p>
          )}
        </form>
      )}
      {notice && <p role={uncertain ? 'alert' : 'status'}>{notice}</p>}
      {confirming && user && minor && (
        <Modal title="Подтвердить начисление" closeDisabled={pending} onClose={() => setConfirming(false)}>
          <p>
            Начислить <strong>{formatBalance(minor, 'RUB')} GF</strong> пользователю{' '}
            <strong>{user.login}</strong> (ID {user.id})?
          </p>
          <ModalFooter>
            <button className="button" disabled={pending} onClick={() => setConfirming(false)}>
              Отмена
            </button>
            <button
              className="button primary"
              aria-busy={pending}
              disabled={pending}
              onClick={() => void grant()}
            >
              Подтвердить
            </button>
          </ModalFooter>
        </Modal>
      )}
    </section>
  );
}
