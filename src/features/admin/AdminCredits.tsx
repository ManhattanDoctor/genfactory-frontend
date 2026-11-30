import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthProvider';
import { Search } from 'lucide-react';
import { CoinId } from '../../../.gnosis-client/coin/CoinId';
import { Modal, ModalFooter } from '../../components/Modal';
import { formatBalance } from '../../lib/money';
import { GenfactoryClient } from './GenfactoryClient';
import './admin.css';

function minorUnits(input: string): string | undefined {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(input.trim());
  if (!match) return;
  const amount = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
  if (amount > 0n && amount <= Number.MAX_SAFE_INTEGER) return amount.toString();
}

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
  const canSearch = useAuth().hasPermission('user', 'search');
  const [focused, setFocused] = useState(false);
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const query = input.trim();
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query), 500);
    return () => clearTimeout(timer);
  }, [query]);
  const suggesting =
    canSearch && focused && !lookup && !!query && query !== '.' && query !== '..' && term === query;
  const matches = useQuery({
    queryKey: ['credit-user-search', session, term],
    queryFn: () => client.userSearch(encodeURIComponent(term)),
    enabled: suggesting,
    retry: false,
  });
  const options = suggesting ? (matches.data ?? []) : [];
  const activeId = options[active]?.id;
  useEffect(() => {
    if (activeId !== undefined)
      document.getElementById('credit-match-' + activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);
  function choose(value: string) {
    setInput(value);
    setLookup(value);
    setFocused(false);
    setActive(0);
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
      setNotice('Начислено ' + formatBalance(minor, 'RUB') + ' GF пользователю ' + user.login + '.');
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
        <label htmlFor="credit-user">{canSearch ? 'Получатель кредитов' : 'Логин или ID пользователя'}</label>
        <div className="credit-lookup">
          <div className="credit-search">
            <input
              id="credit-user"
              role={canSearch ? 'combobox' : undefined}
              aria-autocomplete={canSearch ? 'list' : undefined}
              aria-expanded={canSearch ? options.length > 0 : undefined}
              aria-controls={canSearch ? 'credit-matches' : undefined}
              aria-activedescendant={options[active] ? 'credit-match-' + options[active].id : undefined}
              placeholder={canSearch ? 'Имя, email, телефон или ID' : undefined}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setFocused(false);
                  setActive(0);
                } else if (options.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                  event.preventDefault();
                  setActive(
                    event.key === 'ArrowDown'
                      ? (active + 1) % options.length
                      : (active <= 0 ? options.length : active) - 1,
                  );
                } else if (event.key === 'Enter' && options[active]) {
                  event.preventDefault();
                  const match = options[active];
                  choose(String(match.id));
                }
              }}
              value={input}
              maxLength={254}
              autoComplete="off"
              disabled={pending}
              onChange={(e) => {
                setInput(e.target.value);
                setActive(0);
                setFocused(true);
                setLookup('');
                setNotice('');
                setAmount('');
              }}
            />
            {canSearch && (
              <div
                id="credit-matches"
                role="listbox"
                aria-label="Найденные пользователи"
                hidden={!options.length}
              >
                {options.map((match, index) => (
                  <button
                    key={match.id}
                    id={'credit-match-' + match.id}
                    role="option"
                    aria-selected={index === active}
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(String(match.id))}
                  >
                    {match.preferences?.picture && (
                      <img src={match.preferences.picture} width={24} height={24} alt="" />
                    )}
                    <span>
                      {match.preferences?.name || match.login || match.preferences?.email || 'Пользователь'}
                    </span>
                    <small>ID {match.id}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button className="button" disabled={pending || !input.trim() || recipient.isFetching}>
            <Search size={16} />
            Найти
          </button>
        </div>
        {suggesting && matches.isSuccess && !options.length && <small role="status">Совпадений нет.</small>}
        {suggesting && matches.isError && (
          <small role="status">Подсказки недоступны. Введите точный логин или ID.</small>
        )}
      </form>
      {lookup && recipient.isPending && <p role="status">Ищем пользователя…</p>}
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
          <header>
            <h2>{user.login}</h2>
            <small>ID {user.id}</small>
          </header>
          <div className="credit-balance">
            <span>Текущий баланс</span>
            <strong>{formatBalance(user.balance, 'RUB')} GF</strong>
          </div>
          <label>
            Сумма начисления, GF
            <input
              value={amount}
              maxLength={20}
              inputMode="decimal"
              placeholder="0,00"
              disabled={pending || uncertain}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          {amount && !minor && (
            <p className="error">Введите положительную сумму, до двух знаков после запятой.</p>
          )}
          <button
            className="button primary"
            disabled={!minor || pending || uncertain || recipient.isFetching}
          >
            Начислить кредиты
          </button>
        </form>
      )}
      {notice && <p role={uncertain ? 'alert' : 'status'}>{notice}</p>}
      {confirming && user && minor && (
        <Modal
          title="Подтвердить начисление"
          onClose={() => {
            if (!pending) setConfirming(false);
          }}
        >
          <p>
            Начислить <strong>{formatBalance(minor, 'RUB')} GF</strong> пользователю{' '}
            <strong>{user.login}</strong> (ID {user.id})?
          </p>
          <ModalFooter>
            <button className="button" disabled={pending} onClick={() => setConfirming(false)}>
              Отмена
            </button>
            <button className="button primary" disabled={pending} onClick={() => void grant()}>
              {pending ? 'Начисляем…' : 'Подтвердить'}
            </button>
          </ModalFooter>
        </Modal>
      )}
    </section>
  );
}
