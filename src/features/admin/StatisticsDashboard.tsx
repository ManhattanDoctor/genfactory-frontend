import type { IManagementDashboard } from '../../../.gnosis-client/api/payment';
import { formatNumber } from '../../lib/formatNumber';
import { transactionAmount } from '../account/transactions';

export function StatisticsDashboard({ dashboard }: { dashboard: IManagementDashboard }) {
  const { registrations, activeUsers, starts, errors } = dashboard;
  return (
    <section className="statistics-summary statistics-chart" aria-label="Сводка за период">
      <dl className="transaction-facts statistics-facts">
        <div>
          <dt>Регистрации</dt>
          <dd>{formatNumber(registrations)}</dd>
        </div>
        <div>
          <dt>Активные пользователи</dt>
          <dd>{formatNumber(activeUsers)}</dd>
        </div>
        <div>
          <dt>Запуски</dt>
          <dd>{formatNumber(starts)}</dd>
        </div>
        <div>
          <dt>Ошибки</dt>
          <dd>{formatNumber(errors)}</dd>
        </div>
      </dl>
    </section>
  );
}

export function StatisticsModels({ models }: { models: IManagementDashboard['models'] }) {
  if (!models.length) return null;
  const costs = models.some((item) => item.providerCost !== undefined);
  const columns = ['Запуски', 'Ошибки', 'Потрачено, ₽'];
  if (costs) columns.push('Затраты, ₽', 'Маржа');
  return (
    <section className="statistics-currency">
      <div className="statistics-models" role="region" aria-label="Показатели моделей" tabIndex={0}>
        <table aria-label="По моделям">
          <thead>
            <tr>
              <th scope="col">Модель</th>
              {columns.map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {models.map((row) => {
              const values = [
                formatNumber(row.starts),
                formatNumber(row.errors),
                transactionAmount(row.amount, 'RUB', false, ''),
              ];
              if (costs)
                values.push(
                  row.providerCost == null
                    ? 'Нет полных данных'
                    : transactionAmount(row.providerCost, 'RUB', false, ''),
                  row.marginPercent == null ? '—' : formatNumber(row.marginPercent) + '%',
                );
              return (
                <tr key={row.model}>
                  <th scope="row">{row.model === '—' ? 'Без разбивки' : row.model}</th>
                  {columns.map((label, index) => (
                    <td key={label} data-label={label}>
                      {values[index]}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
