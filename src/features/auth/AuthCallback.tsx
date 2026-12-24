import { loginDestination } from '../../app/appRoute';
import { creditsBuyParam } from '../../lib/topUp';
import { templateListPath } from '../../app/templateRoute';
import { useEffect, useState, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from './AuthProvider';
export function AuthCallback() {
  const [error, setError] = useState('');
  const started = useRef(false);
  const retryDestination = useRef<string | undefined>(undefined);
  const auth = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const params = new URLSearchParams(location.search);
        const raw = sessionStorage.getItem('genfactory.oauth');
        sessionStorage.removeItem('genfactory.oauth');
        history.replaceState(null, '', '/auth/callback');
        const stored = JSON.parse(raw || 'null');
        if (
          !stored ||
          typeof stored.state !== 'string' ||
          !stored.state ||
          params.get('state') !== stored.state ||
          !Number.isFinite(stored.createdAt) ||
          stored.createdAt > Date.now() ||
          Date.now() - stored.createdAt >= 10 * 60_000 ||
          stored.redirectUri !== `${location.origin}/auth/callback`
        )
          throw new Error('Сессия входа истекла. Начните вход заново.');
        const destination = loginDestination(stored.returnTo);
        if (destination) retryDestination.current = stored.returnTo;
        if (params.has('error') || !params.get('code'))
          throw new Error('Вход не завершён. Попробуйте ещё раз.');
        const result = await api.login(params.get('code')!, stored.redirectUri);
        if (typeof result.token?.access !== 'string' || !result.token.access)
          throw new Error('Не удалось завершить вход.');
        auth.acceptSession(result.token);
        if (destination) {
          navigate(destination, { replace: true });
          return;
        }
        // Поддерживаем попытки входа, начатые до обновления приложения.
        const topUp = stored.topUp;
        if (typeof topUp?.search === 'string' && new URLSearchParams(topUp.search).has(creditsBuyParam)) {
          navigate(
            {
              pathname: '/account',
              search: topUp.search,
              hash: typeof topUp.hash === 'string' ? topUp.hash : '',
            },
            { replace: true },
          );
          return;
        }
        const templateId = stored.templateId;
        const target =
          typeof templateId === 'string' && /^[1-9]\d*$/.test(templateId)
            ? `${templateListPath}/${templateId}`
            : '/image';
        navigate(target, { replace: true });
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Не удалось войти');
      }
    })();
  }, [auth, navigate]);
  return (
    <div className="empty-state">
      <h1>{error ? 'Не удалось войти' : 'Открываем вашу студию'}</h1>
      <p className={error ? 'error' : undefined} role={error ? 'alert' : undefined}>
        {error || 'Проверяем аккаунт…'}
      </p>
      {error && (
        <button
          type="button"
          className="button primary"
          disabled={auth.signingIn}
          onClick={() => void auth.signIn(retryDestination.current)}
        >
          {auth.signingIn ? 'Открываем вход…' : 'Попробовать войти снова'}
        </button>
      )}
      {error && (
        <Link to="/" className="button primary">
          На главную
        </Link>
      )}
    </div>
  );
}
