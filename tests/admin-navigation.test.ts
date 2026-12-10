import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { HomeShell } from '../src/app/home/HomeNavigation';

const auth = vi.hoisted(() => ({
  canEditTemplates: false,
  hasPermission: () => false,
  user: { id: 7 },
  balances: {},
}));
vi.mock('../src/features/auth/AuthProvider', () => ({ useAuth: () => auth }));
vi.mock('../src/app/ConversationNavigation', () => ({ ConversationNavigation: () => null }));
vi.mock('../src/components/ActiveJobs', () => ({ ActiveJobs: () => null }));
afterEach(() => vi.unstubAllGlobals());

it.each([true, false])('shows the template administration group only with access (%s)', (canEdit) => {
  auth.canEditTemplates = canEdit;
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const html = renderToStaticMarkup(
    createElement(MemoryRouter, {}, createElement(HomeShell, { children: null })),
  );
  expect(html.includes('aria-label="Администрирование"')).toBe(canEdit);
  expect(html.includes('href="/admin/templates"')).toBe(canEdit);
});
