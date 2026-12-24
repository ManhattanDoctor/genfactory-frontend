import { expect, it } from 'vitest';
import { appRoute, loginDestination } from '../src/app/appRoute';

it.each([
  '/admin/statistics',
  '/admin/templates',
  '/admin/templates/305',
  '/admin/actions',
  '/admin/finance',
  '/admin/pricing',
  '/admin/credits',
  '/library',
  '/artifacts',
  '/account',
  '/group/11',
  '/history',
])('retains the path, filters and anchor of %s through sign-in', (pathname) => {
  expect(appRoute(pathname).requiresAccount).toBe(true);
  expect(loginDestination(pathname + '?tab=operations&transaction=42#details')).toEqual({
    pathname,
    search: '?tab=operations&transaction=42',
    hash: '#details',
  });
});

it.each([
  '/open?conversation=101',
  '/chat?conversation=4',
  '/audio?mode=tts&conversation=5',
  '/video?studio=seedance',
])('returns to workspace link %s', (url) => {
  const target = loginDestination(url)!;
  expect(target.pathname + target.search + target.hash).toBe(url);
});

it.each([
  null,
  {},
  '/',
  '//other.example/account',
  'https://other.example/account',
  '/auth/callback?code=secret',
  '/group/abc',
  '/admin/templates/0',
  '/unknown',
  '/account/../auth/callback',
  '/\\other.example/account',
])('ignores unsupported login destination %j', (target) => {
  expect(loginDestination(target)).toBeUndefined();
});
