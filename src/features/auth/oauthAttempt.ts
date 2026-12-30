const prefix = 'genfactory.oauth.';
const lifetime = 10 * 60_000;

interface IOAuthAttempt {
  state: string;
  createdAt: number;
  redirectUri: string;
  returnTo?: string;
  templateId?: string;
  topUp?: { search: string; hash?: string };
}

function readAttempt(raw: string | null): IOAuthAttempt | undefined {
  if (!raw) return;
  try {
    const attempt: IOAuthAttempt = JSON.parse(raw);
    const age = Date.now() - attempt.createdAt;
    if (
      Number.isFinite(attempt.createdAt) &&
      age >= 0 &&
      age < lifetime &&
      attempt.redirectUri === `${location.origin}/auth/callback`
    )
      return attempt;
  } catch {
    return;
  }
}

export function clearOAuthAttempts(expiredOnly = false): void {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(prefix) && (!expiredOnly || !readAttempt(localStorage.getItem(key))))
      localStorage.removeItem(key);
  }
}

export function saveOAuthAttempt(attempt: IOAuthAttempt): void {
  clearOAuthAttempts(true);
  localStorage.setItem(prefix + attempt.state, JSON.stringify(attempt));
}

export async function takeOAuthAttempt(state: string | null): Promise<IOAuthAttempt | undefined> {
  // Поддерживаем вход, начатый до обновления фронтенда.
  const legacy = sessionStorage.getItem('genfactory.oauth');
  sessionStorage.removeItem('genfactory.oauth');
  if (!state) return;
  const key = prefix + state;
  const take = (): IOAuthAttempt | undefined => {
    const attempt = readAttempt(localStorage.getItem(key) ?? legacy);
    localStorage.removeItem(key);
    return attempt?.state === state ? attempt : undefined;
  };
  return navigator.locks ? navigator.locks.request(key, take) : take();
}
