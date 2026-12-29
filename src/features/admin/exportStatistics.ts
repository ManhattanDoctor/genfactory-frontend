import type { PaymentTransactionStatistics } from '../../../.gnosis-client/api/payment';
import { modelTitle } from '../catalog/presentation';
import { formatDate, statisticsDateInput } from '../account/statisticsPeriod';

function csvCell(value: string) {
  const text = /^[\s]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + text.replaceAll('"', '""') + '"';
}

function csvAmount(amount: string, coinId: string): string {
  if (amount.startsWith('-')) return '-' + csvAmount(amount.slice(1), coinId);
  if (coinId !== 'RUB' && coinId !== 'USD') return amount.replace('.', ',');
  const [whole, fraction = ''] = amount.split('.');
  const cents = whole.padStart(3, '0');
  return cents.slice(0, -2) + ',' + cents.slice(-2) + fraction.replace(/0+$/, '');
}

interface StatisticsExportOptions {
  management: boolean;
  groupId?: number;
  userId?: number;
  memberName?: (id: number) => string;
}

export function exportStatistics(
  items: PaymentTransactionStatistics[],
  from: Date,
  to: Date,
  { management, groupId, userId, memberName }: StatisticsExportOptions,
): void {
  const scope =
    [groupId !== undefined && 'group-' + groupId, userId !== undefined && 'user-' + userId]
      .filter(Boolean)
      .join('-') || 'all';
  const rows = [['Раздел', 'Дата и время (МСК)', 'Модель', 'Потрачено', 'Валюта', 'Списаний']];
  if (memberName) rows[0].push('ID участника', 'Участник');
  for (const item of items) {
    const currency = !management && item.coinId === 'RUB' ? 'GF' : item.coinId;
    if (management && item.providerCost !== undefined)
      rows.push([
        'Расходы поставщика по списаниям',
        '',
        '',
        item.providerCost === null ? 'Нет полных данных' : csvAmount(item.providerCost, item.coinId),
        currency,
        '',
      ]);
    rows.push(['Списано', '', '', csvAmount(item.charged ?? item.amount, item.coinId), currency, '']);
    rows.push(['Возвращено', '', '', csvAmount(item.refunded ?? '0', item.coinId), currency, '']);
    rows.push([
      'Всего',
      '',
      '',
      csvAmount(item.amount, item.coinId),
      currency,
      String(item.transactionCount),
    ]);
    for (const interval of item.intervals) {
      const date = formatDate(new Date(interval.date), {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
      rows.push([
        'По времени',
        date,
        '',
        csvAmount(interval.amount, item.coinId),
        currency,
        String(interval.transactionCount),
      ]);
    }
    for (const model of item.models) {
      const title = model.reference
        ? modelTitle({ reference: model.reference, name: model.reference.model })
        : 'Без разбивки';
      rows.push(['По моделям', '', title, csvAmount(model.amount, item.coinId), currency, '']);
    }
    if (memberName) {
      for (const member of item.users ?? []) {
        if (userId !== undefined && member.userId !== userId) continue;
        rows.push([
          'По участникам',
          '',
          '',
          csvAmount(member.amount, item.coinId),
          currency,
          String(member.transactionCount),
          String(member.userId),
          memberName(member.userId),
        ]);
      }
    }
  }
  const csv = rows
    .map((row) => {
      if (memberName && row.length < rows[0].length) row.push('', '');
      return row.map(csvCell).join(';');
    })
    .join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `genfactory-${scope}-${statisticsDateInput(from)}_${statisticsDateInput(new Date(+to - 1))}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
