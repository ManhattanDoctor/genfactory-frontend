import { getGenfactoryApiUrl } from '../../lib/runtimeConfig';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { SectionHeading } from '../../components/SectionHeading';
import { LoadError } from '../../components/LoadError';
import { formatNumber } from '../../lib/formatNumber';
import './account-form-dialog.css';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal, ModalFooter } from '../../components/Modal';
import { ApiError, request } from '../../lib/api';
import { SelectControl } from '../../components/SelectControl';
import type { SelectTeamPayer } from '../../lib/topUp';
import { teamWalletLabel, topUpAmounts } from '../../lib/money';
import { useAuth } from '../auth/AuthProvider';
import { PaymentWidget } from './PaymentWidget';

interface PaymentResult {
  status: 'pending' | 'credited' | 'canceled' | 'review';
  confirmationToken?: string;
}

type PaymentPhase = 'waiting' | 'delayed' | 'paused';

function PendingPayment({
  phase,
  onCheck,
  onClose,
}: {
  phase: PaymentPhase;
  onCheck: () => void;
  onClose: () => void;
}) {
  const paused = phase === 'paused';

  return (
    <>
      <div className="file-form payment-progress">
        {!paused && <LoadingIndicator centered label="Проверяем платёж" />}
        <div aria-live="polite">
          <SectionHeading primary>
            {phase === 'waiting'
              ? 'Ждём подтверждения платежа'
              : paused
                ? 'Зачисление пока не подтверждено'
                : 'Подтверждение задерживается'}
          </SectionHeading>
          <p className="form-description">
            {phase !== 'waiting'
              ? 'Если ЮKасса подтвердила оплату, не платите повторно. Мы продолжим проверку после закрытия окна.'
              : 'Можно закрыть окно. После зачисления баланс обновится, а платёж появится в операциях.'}
          </p>
        </div>
      </div>
      <ModalFooter>
        {paused && (
          <button type="button" className="button" onClick={onCheck}>
            Проверить ещё раз
          </button>
        )}
        <button type="button" className="button primary" onClick={onClose}>
          Понятно
        </button>
      </ModalFooter>
    </>
  );
}

export function PaymentDialog({
  userId,
  session,
  returnedId,
  onSelectTeam,
  onClose,
}: {
  userId: number;
  session: string;
  returnedId: string | null;
  onSelectTeam?: SelectTeamPayer;
  onClose: () => void;
}) {
  const { isCanTopUp, groups } = useAuth();
  const teams = onSelectTeam
    ? (groups.data ?? []).filter(
        (team) =>
          team.coinId === 'RUB' &&
          Number(team.budget) > 0 &&
          (team.member?.limit == null || Number(team.member.limit.value) > 0),
      )
    : [];
  const [teamId, setTeamId] = useState<number>();
  const team = teams.find((item) => item.id === teamId) ?? teams[0];
  const selectTeam = useMutation({
    retry: false,
    mutationFn: async () => {
      if (team && onSelectTeam) await onSelectTeam(team.id);
    },
    onSuccess: onClose,
  });
  const storageKey = 'genfactory.payment.' + userId;
  const [amount, setAmount] = useState('500');
  const [orderId, setOrderId] = useState(returnedId);
  const [token, setToken] = useState<string>();
  const cache = useQueryClient();
  const [phase, setPhase] = useState<PaymentPhase>('waiting');
  const checkProvider = useRef(
    !!returnedId && sessionStorage.getItem(storageKey)?.endsWith('/' + returnedId),
  );
  const status = useQuery({
    queryKey: ['payment', userId, orderId],
    enabled: !!orderId && !token && phase !== 'paused',
    queryFn: async ({ signal }) => {
      const path = '/payment/' + encodeURIComponent(orderId!);
      const fetchStatus = (check: boolean) =>
        request<PaymentResult>(
          check ? path + '/check' : path,
          { method: check ? 'POST' : 'GET', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) },
          session,
          'json',
          getGenfactoryApiUrl,
        );
      if (checkProvider.current) {
        try {
          const payment = await fetchStatus(true);
          checkProvider.current = false;
          return payment;
        } catch (error) {
          if (signal.aborted || (error instanceof ApiError && error.status === 401)) throw error;
          checkProvider.current = false;
        }
      }
      return fetchStatus(false);
    },
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 3500 : false),
    retry: false,
  });
  const result = status.data?.status;
  const closeAfterCredit = useEffectEvent(onClose);
  const waiting = !!orderId && !token && !status.isError && (!result || result === 'pending');
  useEffect(() => {
    if (result !== 'credited') return;
    const timer = window.setTimeout(() => closeAfterCredit(), 3000);
    return () => window.clearTimeout(timer);
  }, [result]);
  useEffect(() => {
    if (!waiting || phase === 'paused') return;
    const timer = window.setTimeout(() => setPhase(phase === 'waiting' ? 'delayed' : 'paused'), 30000);
    return () => window.clearTimeout(timer);
  }, [waiting, phase]);
  useEffect(() => {
    if (result === 'credited') {
      void cache.invalidateQueries({ queryKey: ['account', session] });
      void cache.invalidateQueries({ queryKey: ['transactions', userId] });
    }
    if (result === 'credited' || result === 'canceled') {
      if (sessionStorage.getItem(storageKey)?.endsWith('/' + orderId)) sessionStorage.removeItem(storageKey);
    }
  }, [result, cache, session, userId, storageKey, amount, orderId]);
  const create = useMutation({
    retry: false,
    mutationFn: async () => {
      const [savedAmount, savedId] = (sessionStorage.getItem(storageKey) || '').split('/');
      const id = savedAmount === amount && savedId ? savedId : crypto.randomUUID();
      sessionStorage.setItem(storageKey, amount + '/' + id);
      const response = await request<PaymentResult>(
        '/payment',
        {
          method: 'POST',
          body: JSON.stringify({ id, rubles: Number(amount) }),
        },
        session,
        'json',
        getGenfactoryApiUrl,
      );
      return { id, response };
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) sessionStorage.removeItem(storageKey);
    },
    onSuccess: ({ id, response }) => {
      setToken(response.confirmationToken);
      setOrderId(id);
    },
  });
  const changeAmount = (value: string) => {
    setAmount(value);
    create.reset();
  };
  const busy = create.isPending || selectTeam.isPending;
  const valid = /^\d+$/.test(amount) && Number(amount) >= 100 && Number(amount) <= 999999;
  return (
    <Modal
      allowExternalOverlay={!!token && !!orderId && (!result || result === 'pending')}
      title="Пополнить баланс"
      className="account-form-dialog"
      closeDisabled={busy}
      onClose={onClose}
    >
      {orderId ? (
        result === 'credited' ? (
          <p role="status">Средства зачислены на ваш баланс.</p>
        ) : result === 'canceled' ? (
          <p role="status">Платёж отменён.</p>
        ) : result === 'review' ? (
          <p role="status">Требуется сверка платежа. Обратитесь в поддержку и укажите номер {orderId}.</p>
        ) : token ? (
          <PaymentWidget token={token} orderId={orderId} />
        ) : status.isError ? (
          <LoadError title="Не удалось получить статус платежа" onRetry={() => void status.refetch()} />
        ) : (
          <PendingPayment
            phase={phase}
            onCheck={() => {
              checkProvider.current = true;
              setPhase('waiting');
            }}
            onClose={onClose}
          />
        )
      ) : (
        <>
          {isCanTopUp ? (
            <>
              <div className="file-form">
                <p className="form-description">
                  Сумма зачислится на баланс после оплаты. Списания - только за успешные генерации.
                </p>
                <div className="amount-presets" role="group" aria-label="Быстрый выбор суммы">
                  {topUpAmounts.map((value) => (
                    <button
                      key={value}
                      disabled={busy}
                      type="button"
                      aria-pressed={String(value) === amount}
                      onClick={() => changeAmount(String(value))}
                    >
                      {formatNumber(value)} GF
                    </button>
                  ))}
                </div>
                <label className="setting-field">
                  <span>Сумма, GF</span>
                  <input
                    type="number"
                    min="100"
                    max="999999"
                    disabled={busy}
                    inputMode="numeric"
                    step="1"
                    value={amount}
                    onChange={(e) => changeAmount(e.target.value)}
                  />
                </label>
              </div>
              {create.isError && (
                <p className="inline-error" role="alert">
                  {create.error.message}
                </p>
              )}
            </>
          ) : (
            <p className="form-description">
              Самостоятельное пополнение баланса временно недоступно. Для начисления GF обратитесь к
              администратору.
            </p>
          )}
          {team && (
            <section className="team-payment-offer" aria-label="Оплата со счёта команды">
              <p className="form-description">Можно оплачивать следующие генерации со счёта команды.</p>
              <div className="team-payment-controls">
                <SelectControl
                  aria-label="Счёт команды"
                  value={team.id}
                  disabled={busy}
                  onChange={(event) => setTeamId(Number(event.target.value))}
                >
                  {teams.map((item) => (
                    <option key={item.id} value={item.id}>
                      {teamWalletLabel(item)}
                    </option>
                  ))}
                </SelectControl>
                <button type="button" className="button" disabled={busy} onClick={() => selectTeam.mutate()}>
                  Выбрать
                </button>
              </div>
              {selectTeam.isError && (
                <p className="inline-error" role="alert">
                  {selectTeam.error.message}
                </p>
              )}
            </section>
          )}
          {isCanTopUp && (
            <ModalFooter>
              <button className="button" disabled={busy} onClick={onClose}>
                Отмена
              </button>
              <button
                className="button primary"
                aria-busy={create.isPending}
                disabled={!valid || busy}
                onClick={() => create.mutate()}
              >
                Оплатить
              </button>
            </ModalFooter>
          )}
        </>
      )}
    </Modal>
  );
}
