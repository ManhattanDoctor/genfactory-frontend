import { Modal } from '../../components/Modal';
import { SectionHeading } from '../../components/SectionHeading';
import { formatDecimalAmount } from '../../lib/formatNumber';
import { currencyLabel } from '../../lib/money';
import type { IPaymentTransaction } from '../../lib/types';
import { transactionAmount, transactionTitle, transactionBalance } from '../account/transactions';

export function operationOwner(item: IPaymentTransaction) {
  return ['Пользователь №' + item.userId, item.groupId && 'Команда №' + item.groupId]
    .filter(Boolean)
    .join(' · ');
}

export function operationDate(item: IPaymentTransaction) {
  return new Date(item.createdDate).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' }) + '\u00a0МСК';
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="cost-line">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function OperationDialog({
  item,
  canRead,
  onClose,
}: {
  item: IPaymentTransaction;
  canRead: boolean;
  onClose: () => void;
}) {
  const billing = canRead ? item.details?.billing : undefined;
  const rates = canRead ? item.details?.rates : undefined;
  const amounts = canRead ? item.details?.amounts : undefined;
  const amount = (value: string) =>
    formatDecimalAmount(value) + ' ' + currencyLabel(billing?.coinId ?? item.coinId);
  return (
    <Modal title={'Операция №' + item.id} className="operation-dialog" onClose={onClose}>
      <div className="operation-body">
        <div>
          <SectionHeading>{transactionTitle(item)}</SectionHeading>
          <p className="form-description">{operationDate(item)}</p>
        </div>
        <dl className="operation-facts">
          <Fact label="Пользователь" value={'№' + item.userId} />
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
                    '1 ' + r.from + ' = ' + formatDecimalAmount(r.value) + ' ' + (r.to === 'RUB' ? '₽' : r.to)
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
    </Modal>
  );
}
