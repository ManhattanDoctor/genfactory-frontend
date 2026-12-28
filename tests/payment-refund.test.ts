import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { OperationDialog } from '../src/features/admin/OperationDialog';
import type { IPaymentTransaction } from '../src/lib/types';

const charge: IPaymentTransaction = {
  userId: 7,
  id: 504,
  type: 'GROUP_TASK_PURCHASE',
  amount: '10500',
  coinId: 'RUB',
  groupId: 5,
  debet: 'CO-00',
  credit: 'GR-00',
  operationId: 'task:55',
  createdDate: '2026-12-01',
  activatedDate: '2026-12-01',
};

function render(item: IPaymentTransaction, canRefund: boolean) {
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(OperationDialog, { item, canRead: true, canRefund, onClose: () => {} }),
    ),
  );
}

it('предлагает вернуть только проведённое списание сотруднику с отдельным правом', () => {
  expect(render(charge, true)).toContain('Вернуть средства');
  expect(render(charge, false)).not.toContain('Вернуть средства');
  for (const change of [
    { amount: '0.00' },
    { activatedDate: null },
    { type: 'GROUP_WITHDRAWAL' },
    { credit: 'PR-00' },
  ])
    expect(render({ ...charge, ...change }, true)).not.toContain('Вернуть средства');
});

it('показывает автора и причину возврата уполномоченному сотруднику', () => {
  const refund = {
    ...charge,
    type: 'REFUND',
    id: 505,
    debet: 'GR-00',
    credit: 'CO-00',
    details: { refund: { transactionId: 504, automatic: false, actorId: 12, reason: 'По обращению' } },
  };
  const page = render({ ...charge, refundTransaction: refund }, true);
  expect(page).not.toContain('Вернуть средства');
  expect(page).toContain('Администратор №12');
  expect(page).toContain('По обращению');
  expect(render(refund, false)).not.toContain('По обращению');
});
