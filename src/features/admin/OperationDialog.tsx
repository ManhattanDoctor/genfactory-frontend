import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { request } from '../../lib/api';
import { Modal, ModalFooter } from '../../components/Modal';
import { SectionHeading } from '../../components/SectionHeading';
import { formatDecimalAmount } from '../../lib/formatNumber';
import { currencyLabel } from '../../lib/money';
import { failureModel, failureStatus, failureTitles } from '../account/FailureOperation';
import type { ManagementTaskFailure, IPaymentTransaction } from '../../lib/types';
import { transactionAmount, transactionTitle, transactionBalance } from '../account/transactions';

export function operationOwner(item: IPaymentTransaction) {
  return ['Пользователь №' + item.userId, item.groupId && 'Команда №' + item.groupId]
    .filter(Boolean)
    .join(' · ');
}

export function operationDate(item: Pick<IPaymentTransaction, 'createdDate'>) {
  return new Date(item.createdDate).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' }) + '\u00a0МСК';
}

export function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="cost-line">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function failureOwner(item: ManagementTaskFailure) {
  const user = item.userId == null ? 'Пользователь удалён' : 'Пользователь №' + item.userId;
  return user + ' · ' + failureWallet(item);
}

function failureWallet(item: ManagementTaskFailure) {
  return item.payer.type === 'GROUP' ? 'Команда №' + item.payer.id : 'Личный счёт';
}

function failureCost(item: ManagementTaskFailure) {
  const amounts = [
    item.rub != null && formatDecimalAmount(item.rub) + ' ₽',
    item.usd != null && formatDecimalAmount(item.usd) + ' USD',
  ].filter(Boolean);
  return amounts.join(' + ') || 'Пока неизвестна';
}

export function OperationDialog({
  item,
  canRead,
  session,
  canRefund,
  conversationPayment,
  onClose,
}: {
  item: IPaymentTransaction | ManagementTaskFailure;
  canRead: boolean;
  session?: string;
  canRefund?: boolean;
  conversationPayment?: boolean;
  onClose: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [reason, setReason] = useState('');
  const client = useQueryClient();
  const refund = useMutation({
    mutationFn: () =>
      request<IPaymentTransaction>(
        '/paymentTransaction/refund',
        {
          method: 'POST',
          body: JSON.stringify({ transactionId: item.id, reason: reason.trim() }),
        },
        session,
      ),
    onSuccess: () =>
      client.invalidateQueries({
        predicate: ({ queryKey }) =>
          [
            'admin-operations',
            'generation-operation',
            'transactions',
            'group-transactions',
            'management-statistics',
            'groups',
            'account',
          ].includes(String(queryKey[0])),
      }),
  });
  if ('reason' in item) {
    return (
      <Modal title="Детали генерации" className="operation-dialog" onClose={onClose}>
        <div className="operation-body">
          <div>
            <SectionHeading>{failureTitles[item.reason]}</SectionHeading>
            <p className="form-description">{operationDate(item)}</p>
          </div>
          <dl className="operation-facts">
            <Fact label="Номер операции" value={item.operationId} />
            <Fact label="Пользователь" value={item.userId == null ? 'Удалён' : '№' + item.userId} />
            <Fact label="Кошелёк" value={failureWallet(item)} />
            <Fact
              label="Тип работы"
              value={item.type === 'VIDEO' ? 'Видео' : item.type === 'IMAGE' ? 'Изображение' : 'Генерация'}
            />
            <Fact label="Модель" value={failureModel(item)} />
            <Fact label="Статус" value={failureStatus(item)} />
            {canRead && <Fact label="Себестоимость" value={failureCost(item)} />}
          </dl>
        </div>
      </Modal>
    );
  }
  const returned = refund.data ?? item.refundTransaction ?? (item.details?.refund ? item : undefined);
  const info = returned?.details?.refund;
  const refundable =
    canRefund &&
    !returned &&
    item.activatedDate &&
    item.debet === 'CO-00' &&
    (item.groupId
      ? item.credit === 'GR-00' &&
        ['GROUP_TASK_PURCHASE', 'GROUP_TOOL_PURCHASE', 'GROUP_AGENT_PURCHASE'].includes(item.type)
      : item.credit === 'PR-00' &&
        ['TASK_PURCHASE', 'TOOL_PURCHASE', 'AGENT_PURCHASE'].includes(item.type)) &&
    /[1-9]/.test(item.amount);
  const billing = canRead ? item.details?.billing : undefined;
  const rates = canRead ? item.details?.rates : undefined;
  const amounts = canRead ? item.details?.amounts : undefined;
  const amount = (value: string) =>
    formatDecimalAmount(value) + ' ' + currencyLabel(billing?.coinId ?? item.coinId);
  function closeRefund() {
    setConfirm(false);
    setReason('');
    refund.reset();
  }

  return (
    <>
      <Modal title={'Операция №' + item.id} className="operation-dialog" onClose={onClose}>
        <div className="operation-body">
          <div>
            <SectionHeading>{conversationPayment ? 'Оплата беседы' : transactionTitle(item)}</SectionHeading>
            <p className="form-description">{operationDate(item)}</p>
          </div>
          <dl className="operation-facts">
            <Fact label="Пользователь" value={'№' + item.userId} />
            {(item.details?.refund?.operationId || item.operationId) && (
              <Fact label="Заказ" value={item.details?.refund?.operationId || item.operationId || ''} />
            )}
            {info && returned && (
              <>
                <Fact label="Списание" value={'№' + info.transactionId} />
                <Fact label="Возврат" value={'№' + returned.id + ' · ' + operationDate(returned)} />
                <Fact
                  label="Вернул"
                  value={
                    info.automatic
                      ? 'Автоматически'
                      : canRefund && info.actorId
                        ? 'Администратор №' + info.actorId
                        : 'Администратор'
                  }
                />
                {canRefund && info.reason && (
                  <Fact
                    label="Причина"
                    value={
                      info.automatic
                        ? (failureTitles[info.reason as ManagementTaskFailure['reason']] ?? info.reason)
                        : info.reason
                    }
                  />
                )}
              </>
            )}
            <Fact
              label="Кошелёк"
              value={transactionBalance(item) || (item.groupId ? 'Команда №' + item.groupId : 'Личный')}
            />
            {item.details?.options?.model && <Fact label="Модель" value={item.details.options.model} />}
            <Fact label="Статус" value={item.activatedDate ? 'Проведено' : 'Ожидает проведения'} />
          </dl>
          {billing || amounts?.length || rates?.length ? (
            <section className="operation-calculation">
              <SectionHeading>Расчёт операции</SectionHeading>
              <dl className="operation-facts">
                {amounts?.map((row, i) => (
                  <Fact
                    key={i}
                    label="Стоимость провайдера"
                    value={formatDecimalAmount(row.amount) + ' ' + row.coinId}
                  />
                ))}
                {rates?.map((r, i) => (
                  <Fact
                    key={r.from + r.to + i}
                    label="Курс при расчёте"
                    value={
                      '1 ' +
                      r.from +
                      ' = ' +
                      formatDecimalAmount(r.value) +
                      ' ' +
                      (r.to === 'RUB' ? '₽' : r.to)
                    }
                  />
                ))}
                {billing && (
                  <>
                    <Fact label="Базовая стоимость" value={amount(billing.baseAmount)} />
                    <Fact label="Общая наценка" value={formatDecimalAmount(billing.markupPercent) + '%'} />
                    <Fact label="Розничная цена" value={amount(billing.retailAmount)} />
                    <Fact
                      label={Number(billing.adjustmentPercent) < 0 ? 'Скидка' : 'Корректировка'}
                      value={formatDecimalAmount(billing.adjustmentPercent) + '%'}
                    />
                  </>
                )}
              </dl>
            </section>
          ) : null}
          <strong className="operation-total">
            <span>Итого</span> <span>{transactionAmount(item.amount, item.coinId, true)}</span>
          </strong>
        </div>
        {refundable && (
          <ModalFooter className="account-form-actions">
            <button type="button" className="button primary" onClick={() => setConfirm(true)}>
              Вернуть средства
            </button>
          </ModalFooter>
        )}
      </Modal>
      {refundable && confirm && (
        <Modal
          title="Вернуть средства?"
          className="account-form-dialog"
          closeDisabled={refund.isPending}
          onClose={closeRefund}
        >
          <form
            className="file-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (reason.trim() && !refund.isPending) refund.mutate();
            }}
          >
            <strong>
              Списание №{item.id} · {transactionAmount(item.amount, item.coinId, true)}
            </strong>
            <p className="form-description">
              {conversationPayment && 'Вернётся вся сумма списания за беседу. '}
              {item.groupId
                ? 'Деньги вернутся на счёт команды №' + item.groupId + '.'
                : 'Деньги вернутся на личный счёт пользователя №' + item.userId + '.'}
            </p>
            <label className="setting-field">
              Причина возврата (видна администраторам)
              <input
                required
                maxLength={500}
                disabled={refund.isPending}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            {refund.isError && (
              <p className="inline-error" role="alert">
                Не удалось подтвердить возврат. Проверьте историю или повторите запрос.
              </p>
            )}
            <ModalFooter className="account-form-actions">
              <button type="button" className="button" disabled={refund.isPending} onClick={closeRefund}>
                Отмена
              </button>
              <button className="button primary" disabled={!reason.trim() || refund.isPending}>
                {refund.isPending ? 'Возвращаем…' : 'Вернуть'}
              </button>
            </ModalFooter>
          </form>
        </Modal>
      )}
    </>
  );
}
