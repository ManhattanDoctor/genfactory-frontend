import { afterEach, expect, it, vi } from 'vitest';
import { throwNetworkError } from '../src/lib/networkError';

afterEach(() => vi.unstubAllGlobals());

it.each(['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.'])(
  'explains a browser transport error: %s',
  (message) => {
    vi.stubGlobal('navigator', { onLine: true });
    expect(() => throwNetworkError(new TypeError(message))).toThrow('Не удалось связаться с сервером');
  },
);

it('distinguishes an offline device and a timed out response', () => {
  vi.stubGlobal('navigator', { onLine: false });
  expect(() => throwNetworkError(new TypeError('Failed to fetch'))).toThrow('Нет подключения к интернету');
  expect(() => throwNetworkError(new DOMException('Timed out', 'TimeoutError'))).toThrow(
    'Сервер не успел ответить',
  );
});

it('preserves cancellation and unrelated errors', () => {
  for (const original of [new DOMException('Cancelled', 'AbortError'), new TypeError('Invalid URL')]) {
    expect(() => throwNetworkError(original)).toThrow(original);
  }
});
