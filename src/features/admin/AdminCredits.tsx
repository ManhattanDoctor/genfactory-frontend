import { SectionHeading } from '../../components/SectionHeading';
import { showNotification } from '../../components/Notification';
import { useAuth } from '../auth/AuthProvider';
import {
  COIN_CORRECTION_REASON_MAX_LENGTH,
  type ICoinBalanceEditDto,
} from '../../../.gnosis-client/api/coin/ICoinBalanceEditDto';
import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { CoinId } from '../../../.gnosis-client/coin/CoinId';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { Modal, ModalFooter } from '../../components/Modal';
import { formatBalance, minorUnits } from '../../lib/money';
import type { GenfactoryClient } from './GenfactoryClient';
import { UserSearch } from '../../components/UserSearch';

type Grant = ICoinBalanceEditDto & { traceId: string };

function readGrant(key: string): Grant | null {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  const item = JSON.parse(raw);
  if (
    !Number.isSafeInteger(item?.userId) ||
    item.userId <= 0 ||
    item.coinId !== CoinId.RUB ||
    typeof item.amount !== 'string' ||
    !/^[1-9]\d*$/.test(item.amount) ||
    typeof item.reason !== 'string' ||
    !item.reason.trim() ||
    typeof item.traceId !== 'string' ||
    !item.traceId
  ) {
    throw new Error('INVALID_GRANT');
  }
  return item;
}

export default function AdminCredits({ client, session }: { client: GenfactoryClient; session: string }) {
  const { user } = useAuth();
  return (
    user && <CreditForm key={user.id} storageKey={'gf:credit:' + user.id} client={client} session={session} />
  );
}

function CreditForm({
  client,
  session,
  storageKey,
}: {
  client: GenfactoryClient;
  session: string;
  storageKey: string;
}) {
  const [unresolved, setUnresolved] = useState<Grant | null>(() => {
    try {
      return readGrant(storageKey);
    } catch {
      return null;
    }
  });
  const [retry, setRetry] = useState(false);
  const [reason, setReason] = useState('');
  const cache = useQueryClient();
  const [input, setInput] = useState('');
  const [lookup, setLookup] = useState('');
  const [amount, setAmount] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const [notice, setNotice] = useState('');

  function choose(value: string) {
    setInput(value);
    setLookup(value);
    setAmount('');
    setNotice('');
    setReason('');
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
  async function grant(check = false) {
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setNotice('');
    setRetry(false);
    try {
      await navigator.locks.request(storageKey, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          setNotice('Начисление уже обрабатывается в другой вкладке. Проверьте историю операций.');
          return;
        }
        const stored = readGrant(storageKey);
        if (JSON.stringify(stored) !== JSON.stringify(unresolved)) {
          setUnresolved(stored);
          setNotice('Начисление изменилось в другой вкладке. Проверьте историю операций.');
          setAmount('');
          return;
        }
        let item = stored;
        if (!item) {
          if (check || !user || !minor || !reason.trim()) return;
          item = {
            userId: user.id,
            coinId: CoinId.RUB,
            amount: minor,
            reason: reason.trim(),
            traceId: crypto.randomUUID(),
          };
          localStorage.setItem(storageKey, JSON.stringify(item));
        }
        try {
          if (check) {
            const status = await client.coinBalanceEditStatus(item);
            if (status?.applied === false) {
              setRetry(true);
              setNotice('Проводка пока не найдена. Повтор отправит тот же запрос.');
              return;
            }
            if (status?.applied !== true) throw new Error('INVALID_STATUS');
          } else await client.coinBalanceEdit(item);
        } catch {
          // Транспорт может вернуть код 400 даже при потере ответа.
          setUnresolved(item);
          setNotice('Не удалось подтвердить начисление. Проверьте его ещё раз.');
          return;
        }
        localStorage.removeItem(storageKey);
        setUnresolved(null);
        setAmount('');
        setReason('');
        showNotification(
          'Начислено ' + formatBalance(item.amount, 'RUB') + ' GF пользователю № ' + item.userId + '.',
        );
        for (const queryKey of [
          ['account', session],
          ['transactions'],
          ['actions'],
          ['credit-recipient', session],
        ]) {
          void cache.invalidateQueries({ queryKey });
        }
      });
    } catch {
      setNotice('Проверьте доступ к хранилищу браузера и историю операций перед повтором.');
    } finally {
      submitting.current = false;
      setConfirming(false);
      setPending(false);
    }
  }
  if (unresolved)
    return (
      <section className="template-panel">
        <SectionHeading>Начисление требует проверки</SectionHeading>
        <p>
          Пользователь № {unresolved.userId} · {formatBalance(unresolved.amount, 'RUB')} GF
        </p>
        <p>{unresolved.reason}</p>
        {notice && <p role="alert">{notice}</p>}
        <button className="button primary" disabled={pending} onClick={() => void grant(true)}>
          Проверить начисление
        </button>
        {retry && (
          <button className="button" disabled={pending} onClick={() => void grant()}>
            Повторить начисление
          </button>
        )}
      </section>
    );
  return (
    <>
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
              setReason('');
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
            if (minor && reason.trim() && !pending) setConfirming(true);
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
          <label htmlFor="credit-reason">Причина начисления</label>
          <input
            id="credit-reason"
            required
            disabled={pending}
            value={reason}
            maxLength={COIN_CORRECTION_REASON_MAX_LENGTH}
            onChange={(e) => setReason(e.target.value)}
          />
          <label htmlFor="credit-amount">Сумма начисления, GF</label>
          <div className="credit-field-row">
            <input
              id="credit-amount"
              value={amount}
              maxLength={20}
              inputMode="decimal"
              placeholder="0,00"
              disabled={pending}
              onChange={(e) => setAmount(e.target.value)}
            />
            <button
              className="button primary"
              disabled={!minor || pending || !reason.trim() || recipient.isFetching}
            >
              Начислить
            </button>
          </div>
          {amount && !minor && (
            <p className="error">Введите положительную сумму, до двух знаков после запятой.</p>
          )}
        </form>
      )}
      {notice && <p role="alert">{notice}</p>}
      {confirming && user && minor && (
        <Modal title="Подтвердить начисление" closeDisabled={pending} onClose={() => setConfirming(false)}>
          <p>
            Начислить <strong>{formatBalance(minor, 'RUB')} GF</strong> пользователю{' '}
            <strong>{user.login}</strong> (ID {user.id})?
          </p>
          <p>Причина — {reason.trim()}</p>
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
    </>
  );
}
