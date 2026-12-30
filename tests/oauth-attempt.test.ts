import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearOAuthAttempts, saveOAuthAttempt, takeOAuthAttempt } from '../src/features/auth/oauthAttempt';

function storage() {
  const values: Record<string, string> = {};
  return Object.assign(values, {
    getItem: (key: string) => values[key] ?? null,
    setItem: (key: string, value: string) => (values[key] = value),
    removeItem: (key: string) => delete values[key],
  });
}

const origin = 'https://genfactory-test.ru';
const attempt = { state: 'first', redirectUri: origin + '/auth/callback', returnTo: '/account' };

beforeEach(() => {
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  vi.stubGlobal('location', { origin });
  vi.stubGlobal('navigator', {});
});

afterEach(() => vi.unstubAllGlobals());

it('accepts an email callback once in another tab without consuming a parallel login', async () => {
  const first = { ...attempt, createdAt: Date.now() };
  saveOAuthAttempt(first);
  saveOAuthAttempt({ ...first, state: 'second' });
  vi.stubGlobal('sessionStorage', storage());
  expect(await takeOAuthAttempt('unknown')).toBeUndefined();
  expect(await takeOAuthAttempt(first.state)).toEqual(first);
  expect(await takeOAuthAttempt(first.state)).toBeUndefined();
  expect(await takeOAuthAttempt('second')).toMatchObject({ state: 'second' });
});

it.each([
  { createdAt: Date.now() - 600_000 },
  { createdAt: Date.now() + 600_000 },
  { createdAt: Date.now(), redirectUri: 'https://other.example/auth/callback' },
])('rejects invalid login data %o', async (invalid) => {
  saveOAuthAttempt({ ...attempt, ...invalid });
  expect(await takeOAuthAttempt(attempt.state)).toBeUndefined();
});

it('clears pending logins on logout without touching unrelated data', async () => {
  localStorage.setItem('preference', 'keep');
  saveOAuthAttempt({ ...attempt, createdAt: Date.now() });
  clearOAuthAttempts();
  expect(await takeOAuthAttempt(attempt.state)).toBeUndefined();
  expect(localStorage.getItem('preference')).toBe('keep');
});

it('consumes an attempt started in the same tab before the update', async () => {
  sessionStorage.setItem('genfactory.oauth', JSON.stringify({ ...attempt, createdAt: Date.now() }));
  expect(await takeOAuthAttempt(attempt.state)).toMatchObject(attempt);
  expect(await takeOAuthAttempt(attempt.state)).toBeUndefined();
});
