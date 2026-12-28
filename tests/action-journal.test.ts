import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import ActionJournal from '../src/features/account/ActionJournal';

vi.mock('../src/features/auth/AuthProvider', () => ({ useAuth: () => ({ hasPermission: () => false }) }));

it('различает общую наценку, личное правило и условия участника в конкретной команде', () => {
  const client = new QueryClient();
  const scopes = [{}, { userId: 14 }, { billingGroupId: 3 }, { userId: 14, billingGroupId: 3 }];
  client.setQueryData(['actions', 8, '/management/action', '', undefined, undefined, 0], {
    items: scopes.map(({ userId, billingGroupId }, id) => ({
      id,
      userId,
      actorId: 8,
      date: '2026-12-10T09:00:00Z',
      type: 'BILLING_RULE_CHANGED',
      details: {
        billingRuleId: id + 1,
        billingGroupId,
        previous: { percent: '-5.25' },
        current: { percent: '0' },
      },
    })),
    pages: 1,
  });
  const html = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(ActionJournal, { session: 'test', userId: 8 }),
    ),
  );
  for (const title of ['Общая наценка', 'Личный кошелёк №14', 'Команда №3', 'Команда №3 · участник №14']) {
    expect(html).toContain(`Автор № 8 · ${title} · -5,25% → 0%`);
  }
  client.clear();
});
