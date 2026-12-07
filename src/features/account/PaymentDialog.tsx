import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal, ModalFooter } from '../../components/Modal';
import { ApiError, request } from '../../lib/api';
import { topUpAmounts } from '../../lib/money';
import { useAuth } from '../auth/AuthProvider';
import { PaymentWidget } from './PaymentWidget';

interface PaymentResult {
  status: 'pending' | 'credited' | 'canceled' | 'review';
  confirmationToken?: string;
}

export function PaymentDialog({
  userId,
  session,
  returnedId,
  onClose,
}: {
  userId: number;
  session: string;
  returnedId: string | null;
  onClose: () => void;
}) {
  const { isCanTopUp } = useAuth();
  const storageKey = 'genfactory.payment.' + userId;
  const [amount, setAmount] = useState('500');
  const [orderId, setOrderId] = useState(returnedId);
  const [token, setToken] = useState<string>();
  const cache = useQueryClient();
  const status = useQuery({
    queryKey: ['payment', userId, orderId],
    enabled: !!orderId && !token,
    queryFn: ({ signal }) =>
      request<PaymentResult>(
        '/payment/' + encodeURIComponent(orderId!),
        { signal },
        session,
        'json',
        '/genfactory/api',
      ),
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 3500 : false),
    retry: false,
  });
  const result = status.data?.status;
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
        '/genfactory/api',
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
  const valid = /^\d+$/.test(amount) && Number(amount) >= 100 && Number(amount) <= 999999;
  return (
    <Modal
      title="Пополнить баланс"
      className="account-form-dialog"
      closeDisabled={create.isPending}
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
          <div role="alert">
            Не удалось получить статус платежа.{' '}
            <button className="button" onClick={() => void status.refetch()}>
              Повторить
            </button>
          </div>
        ) : (
          <p role="status">Проверяем статус платежа…</p>
        )
      ) : (
        <>
          <div className="file-form">
            <p className="form-description">
              Сумма зачислится на баланс после оплаты. Списания - только за успешные генерации.
            </p>
            <div className="amount-presets" role="group" aria-label="Быстрый выбор суммы">
              {topUpAmounts.map((value) => (
                <button
                  key={value}
                  disabled={create.isPending}
                  type="button"
                  aria-pressed={String(value) === amount}
                  onClick={() => changeAmount(String(value))}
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
                max="999999"
                disabled={create.isPending}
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
          <ModalFooter>
            <button className="button" disabled={create.isPending} onClick={onClose}>
              Отмена
            </button>
            <button
              className="button primary"
              aria-busy={create.isPending}
              disabled={!valid || create.isPending || !isCanTopUp}
              onClick={() => create.mutate()}
            >
              Оплатить
            </button>
          </ModalFooter>
        </>
      )}
    </Modal>
  );
}
