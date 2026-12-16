import { throwNetworkError } from './networkError';

class RuntimeConfig {
  private pending?: Promise<string>;

  public constructor(
    private readonly endpoint: () => Promise<string>,
    private readonly key: 'apiUrl' | 'gnosisApiUrl',
  ) {}

  public getUrl(): Promise<string> {
    return (this.pending ??= this.load().catch((error) => {
      this.pending = undefined;
      throwNetworkError(error);
    }));
  }

  private async load(): Promise<string> {
    const endpoint = await this.endpoint();
    const response = await fetch(endpoint, {
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('application/json'))
      throw new Error(`Не удалось загрузить настройки Genfactory. Проверьте ${endpoint}.`);
    const value = (await response.json())?.[this.key];
    const error = new Error(`Некорректный адрес API в ${endpoint}.`);
    if (typeof value !== 'string' || !/^(https?:\/\/[^/]|\/(?!\/))/.test(value) || /[\\\s?#]/.test(value))
      throw error;
    const url = new URL(value, location.origin);
    if (url.username || url.password || (location.origin.startsWith('https:') && url.protocol !== 'https:'))
      throw error;
    return url.href.replace(/\/+$/, '');
  }
}

const genfactory = new RuntimeConfig(async () => '/config.json', 'apiUrl');
const gnosis = new RuntimeConfig(async () => (await genfactory.getUrl()) + '/config', 'gnosisApiUrl');

export function getGenfactoryApiUrl(): Promise<string> {
  return genfactory.getUrl();
}

export function getGnosisApiUrl(): Promise<string> {
  return gnosis.getUrl();
}
