import { throwNetworkError } from './networkError';

let pending: Promise<string> | undefined;

async function loadGnosisApiUrl(): Promise<string> {
  const response = await fetch('/genfactory/api/config', {
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('Не удалось загрузить настройки Genfactory.');
  const { gnosisApiUrl } = await response.json();
  if (
    typeof gnosisApiUrl !== 'string' ||
    !/^(https?:\/\/|\/(?!\/))/.test(gnosisApiUrl) ||
    gnosisApiUrl.includes('\\')
  )
    throw new Error('Некорректный адрес API Gnosis.');
  const url = new URL(gnosisApiUrl, location.origin);
  if (url.username || url.password || url.search || url.hash)
    throw new Error('Некорректный адрес API Gnosis.');
  return url.href.replace(/\/+$/, '');
}

export function getGnosisApiUrl(): Promise<string> {
  return (pending ??= loadGnosisApiUrl().catch((error) => {
    pending = undefined;
    throwNetworkError(error);
  }));
}
