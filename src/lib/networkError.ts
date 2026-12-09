const fetchFailure =
  /^(failed to fetch|fetch failed|load failed|networkerror when attempting to fetch resource\.?|network connection lost)$/i;

export function networkErrorMessage(error: unknown): string | undefined {
  if (!(error instanceof Error)) return;
  if (error.name === 'TimeoutError') return 'Сервер не успел ответить. Возможно, соединение медленное.';
  const failedFetch = error instanceof TypeError && fetchFailure.test(error.message);
  if (!failedFetch && error.name !== 'NetworkError') return;
  return globalThis.navigator?.onLine === false
    ? 'Нет подключения к интернету. Проверьте Wi-Fi или мобильную сеть.'
    : 'Не удалось связаться с сервером. Проверьте подключение к интернету.';
}

export function throwNetworkError(error: unknown): never {
  const message = networkErrorMessage(error);
  if (message) throw new Error(message, { cause: error });
  throw error;
}
