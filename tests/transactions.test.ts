import { describe, expect, it } from 'vitest';
import {
  breakdown,
  transactionModels,
  transactionFacts,
  transactionTitle,
  direction,
  transactionAmount,
  transactionBalance,
  conversationLink,
} from '../src/features/account/transactions';
import type { IGnosisFile, IPaymentTransaction } from '../src/lib/types';
const payment: IPaymentTransaction = {
  id: 242,
  type: 'TASK_PURCHASE',
  userId: 7,
  coinId: 'RUB',
  amount: '965.16',
  debet: 'CO-00',
  credit: 'PR-00',
  createdDate: '2026-11-02T07:04:00Z',
  details: {
    model: 'OPEN_AI_CONVERSATION',
    source: { type: 'CONVERSATION', id: 49 },
    amounts: [{ amount: '0.096516', coinId: 'USD' }],
    rates: [{ from: 'USD', to: 'RUB', value: '100' }],
    consumption: {
      model: { input: 5651, output: 252 },
      tools: [{ type: 'IMAGE', status: 'FINAL', amounts: [{ amount: '0.08219', coinId: 'USD' }] }],
    },
  },
};
describe('balance amounts and attribution', () => {
  it('only labels the balance for team charges and transfers', () => {
    expect(transactionBalance(payment)).toBeUndefined();
    const teamPayment = { ...payment, groupId: 3, credit: 'GR-00' as const };
    expect(transactionBalance({ ...teamPayment, type: 'GROUP_TASK_PURCHASE' })).toBe('Команда № 3');
    expect(transactionBalance({ ...teamPayment, type: 'GROUP_TOP_UP_PERSONAL' })).toBe(
      'Личный баланс → Команда № 3',
    );
    expect(transactionBalance({ ...teamPayment, type: 'GROUP_WITHDRAWAL' })).toBe(
      'Команда № 3 → Личный баланс',
    );
  });

  it('labels the assistant separately when the video expense is referenced but not included', () => {
    expect(
      transactionTitle({
        ...payment,
        details: {
          ...payment.details,
          consumption: {
            tools: [
              { type: 'VIDEO', amounts: [], status: 'PENDING', pending: [{ operationId: 'async-job:45' }] },
            ],
          },
        },
      }),
    ).toBe('Работа ассистента');
    expect(transactionTitle({ ...payment, details: { model: 'OPEN_ROUTER_VIDEO' } })).toBe('Создание видео');
    expect(transactionTitle(payment)).toBe('Изображение');
  });
  it('rounds provider costs to kopecks and preserves the requested unit below one kopeck', () => {
    expect(transactionAmount('14469.39', 'RUB', false, '')).toBe('144,69');
    expect(transactionAmount('31558.92', 'RUB', false, '₽')).toBe('315,59 ₽');
    expect(transactionAmount('0.2', 'RUB', false, '')).toBe('< 0,01');
    expect(transactionAmount('0.2', 'RUB', false, '₽')).toBe('< 0,01 ₽');
  });
  it('keeps every decimal digit in exact amounts and rounds only the summary', () => {
    expect(transactionAmount('1590.45000000000004', 'RUB')).toBe('15,90 GF');
    expect(transactionAmount('1590.45000000000004', 'RUB', true)).toBe('15,9045000000000004 GF');
    expect(transactionAmount('99.49999999999999999', 'RUB')).toBe('0,99 GF');
    expect(transactionAmount('965.16', 'RUB', true)).toBe('9,6516 GF');
    expect(transactionAmount('965.16', 'RUB')).toBe('9,65 GF');
    expect(transactionAmount('0.000000000001', 'RUB', true)).toBe('0,00000000000001 GF');
    expect(transactionAmount('0.000000000001', 'RUB')).toBe('< 0,01 GF');
    expect(transactionAmount('900719925474099100', 'RUB', true).replace(/\s/g, '')).toBe(
      '9007199254740991,00GF',
    );
    expect(transactionAmount('100.5', 'RUB')).toBe('1,01 GF');
  });
  it('separates the actual image cost and assistant cost using the recorded exchange rate', () => {
    expect(breakdown(payment)).toEqual([
      { label: 'Ассистент', amount: '143.26' },
      { label: 'Изображение', amount: '821.9' },
    ]);
    expect(conversationLink(payment)).toBe('/open?conversation=49');
    expect(direction(payment)).toBe('expense');
    expect(direction({ ...payment, debet: 'PR-00', credit: 'CO-00' })).toBe('income');
    expect(direction({ ...payment, credit: 'GR-00' })).toBe('other');
  });
  it('does not invent a breakdown for missing rates, pending tool cost or a mismatched total', () => {
    expect(breakdown({ ...payment, details: { ...payment.details, rates: [] } })).toBeUndefined();
    expect(breakdown({ ...payment, amount: '1000' })).toBeUndefined();
    expect(
      breakdown({
        ...payment,
        details: {
          ...payment.details,
          consumption: { tools: [{ type: 'IMAGE', status: 'PENDING', amounts: [] }] },
        },
      }),
    ).toBeUndefined();
  });
  it('never guesses a conversation from a transaction id or another source type', () => {
    expect(conversationLink({ ...payment, details: {} })).toBeUndefined();
    expect(conversationLink({ ...payment, details: { source: { type: 'FILE', id: 49 } } })).toBeUndefined();
  });
});

it('shows settings only for used tools and keeps selected models distinct from results', () => {
  const reference = { provider: 'OPEN_ROUTER_TEXT', model: 'google/gemini-2.5-pro' };
  const t: IPaymentTransaction = {
    ...payment,
    details: {
      ...payment.details,
      options: { tools: ['IMAGE', { uid: 'VIDEO_RECOGNITION', settings: { model: reference } }] },
      consumption: { tools: [{ type: 'VIDEO_RECOGNITION' }] },
    },
  };
  expect(transactionModels(t)).toEqual([{ label: 'Выбранная модель · Анализ видео', reference }]);
  expect(transactionModels({ ...t, details: { ...t.details, consumption: { tools: [] } } })).toEqual([]);
  expect(transactionModels(payment)).toEqual([]);
});

it('uses owned result metadata independently of requested models and deduplicates it', () => {
  const reference = { provider: 'OPEN_AI_IMAGE_GPT', model: 'gpt-image-1-mini' };
  const result = {
    userId: 7,
    origin: { kind: 'GENERATION', generation: { model: reference } },
  } as IGnosisFile;
  expect(transactionModels({ ...payment, results: [result, result, { ...result, userId: 8 }] })).toEqual([
    { label: 'Модель результата', reference },
  ]);
  expect(transactionModels({ ...payment, results: [{ ...result, userId: 8 }] })).toEqual([]);
});

it('prefers confirmed call models over saved selection without changing the breakdown', () => {
  const selected = { provider: 'OPEN_ROUTER_IMAGE', model: 'selected' };
  const actual = { provider: 'OPEN_AI_IMAGE_GPT', model: 'actual' };
  const t: IPaymentTransaction = {
    ...payment,
    details: {
      ...payment.details,
      options: { tools: [{ uid: 'IMAGE', settings: { model: selected } }] },
      consumption: { tools: [{ ...payment.details!.consumption!.tools![0], models: [actual] }] },
    },
  };
  expect(transactionModels(t)).toEqual([{ label: 'Модель вызова · Изображение', reference: actual }]);
  expect(breakdown(t)).toEqual(breakdown(payment));
});

it('shows one model when the requested video model matches the result and keeps a different result', () => {
  const reference = { provider: 'OPEN_ROUTER_VIDEO', model: 'x-ai/grok-imagine-video-1.5-lite' };
  const file = {
    userId: payment.userId,
    origin: { kind: 'GENERATION', generation: { model: reference } },
  } as IGnosisFile;
  const details = { model: reference.provider, options: { model: reference.model } };
  const facts = transactionFacts({ ...payment, details, results: [file] });
  expect(facts.map((fact) => fact.label)).toEqual(['Модель']);
  expect(
    transactionFacts({
      ...payment,
      details: { ...details, options: { model: 'another-model' } },
      results: [file],
    }).map((fact) => fact.label),
  ).toEqual(['Модель', 'Модель результата']);
});

it('links a team refund without treating it as personal income', () => {
  const item = {
    ...payment,
    type: 'REFUND',
    groupId: 11,
    credit: 'CO-00',
    debet: 'GR-00',
    details: { refund: { transactionId: 501, operationId: 'task:44', automatic: true } },
  };
  expect(direction(item)).toBe('other');
  expect(direction(item, 'GR-00')).toBe('income');
  expect(transactionBalance(item)).toBe('Команда № 11');
  expect(transactionFacts(item)).toContainEqual({ label: 'Списание', value: '№501' });
  expect(transactionAmount('-10500', 'RUB')).toBe('−105,00 GF');
});
