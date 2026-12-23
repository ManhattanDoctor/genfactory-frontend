import { ResourceType, ResourceScope } from '../../../.gnosis-client/Permission';
import { getGenfactoryApiUrl } from '../../lib/runtimeConfig';
import { creditsBuyParam } from '../../lib/topUp';
import { templateIdFromPath } from '../../app/templateRoute';
import { PermissionService } from '../../lib/PermissionService';
import type { IOpenIdTokenRefreshable } from '@ts-core/openid-common';
import { sessionService, TOKEN_KEY } from '../../lib/SessionService';
import type { ReactElement } from 'react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { IOpenIdResource } from '@ts-core/openid-common';
import { request, api, getSession, setSession, SESSION_KEY } from '../../lib/api';
import type { IInitResponse, ISessionGroup } from '../../lib/types';

interface IAuth {
  isCanTopUp: boolean;
  groups: UseQueryResult<ISessionGroup[], Error>;
  canEditTemplates: boolean;
  financeAccess: { pricing: boolean; rates: boolean; credits: boolean };
  canViewFinance: boolean;
  canViewStatistics: boolean;
  permissionAccessLoading: boolean;
  permissionAccessError: Error | null;
  templateAccessLoading: boolean;
  templateAccessError: Error | null;
  session: string | null;
  hasPermission: (name: ResourceType, scope: ResourceScope) => boolean;
  user?: IInitResponse['user'];
  balances: Record<string, string>;
  loading: boolean;
  error: Error | null;
  signIn: () => Promise<void>;
  signInError: string;
  signingIn: boolean;
  acceptSession: (token: IOpenIdTokenRefreshable) => void;
  signOut: () => Promise<void>;
  refresh: () => Promise<boolean>;
}
const Context = createContext<IAuth | null>(null);
export function AuthProvider({ children }: { children: ReactNode }): ReactElement {
  const [session, changeSession] = useState(getSession);
  const client = useQueryClient();
  const permissions = PermissionService.get(client);
  const templateAccess = useQuery({
    queryKey: ['genfactory-session', session],
    enabled: !!session,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const data = await request<
        IInitResponse & {
          isCanTopUp?: boolean;
          groups?: ISessionGroup[];
          resources: { gnosis: IOpenIdResource[]; genfactory: IOpenIdResource[] };
        }
      >('/session', { signal }, session, 'json', getGenfactoryApiUrl);
      if (!signal.aborted && getSession() === session && session) {
        const seed = <T,>(key: readonly unknown[], value: T) => {
          const state = client.getQueryState(key);
          if (!state?.isInvalidated && state?.data === undefined) client.setQueryData(key, value);
        };
        if (data.user && data.balances)
          seed(['account', session], { user: data.user, balances: data.balances });
        if (data.user && Array.isArray(data.groups)) seed(['groups', data.user.id], data.groups);
        if (Array.isArray(data.resources.gnosis))
          seed(['permissions', session], PermissionService.toResources(data.resources.gnosis));
      }
      return data;
    },
    select: (data) => ({
      isCanTopUp: data.isCanTopUp === true,
      canEditTemplates: data.resources.genfactory.some(
        (item) => item.name === 'template' && item.scopes.includes(ResourceScope.EDIT),
      ),
    }),
    retry: false,
  });
  const sessionFetched = !!session && templateAccess.isFetched;
  const gnosisAccess = useQuery({ ...permissions.options(session), enabled: sessionFetched });
  const currentSession = useRef(session);
  currentSession.current = session;
  const signInStarted = useRef(false);
  const [signInError, setSignInError] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const query = useQuery({
    queryKey: ['account', session],
    queryFn: api.init,
    enabled: sessionFetched,
    retry: false,
  });
  const groups = useQuery<ISessionGroup[]>({
    queryKey: ['groups', query.data?.user.id],
    queryFn: api.fileGroups,
    enabled: !!session && !!query.data?.user && templateAccess.isFetched,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const acceptSession = (token: IOpenIdTokenRefreshable) => {
    client.clear();
    changeSession(sessionService.accept(token));
  };
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      signInStarted.current = false;
      setSigningIn(false);
      sessionStorage.removeItem('genfactory.oauth');
    };
    const expired = () => {
      setSession(null);
      changeSession(null);
      client.clear();
    };
    const synchronize = (event: StorageEvent) => {
      if (event.storageArea !== localStorage || (event.key !== TOKEN_KEY && event.key !== null)) return;
      sessionStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem('genfactory.idToken');
      const next = getSession();
      if (currentSession.current !== next) client.clear();
      currentSession.current = next;
      changeSession(next);
    };
    window.addEventListener('genfactory:unauthorized', expired);
    window.addEventListener('storage', synchronize);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('genfactory:unauthorized', expired);
      window.removeEventListener('storage', synchronize);
      window.removeEventListener('pageshow', restore);
    };
  }, [client]);
  const signIn = async () => {
    if (signInStarted.current) return;
    signInStarted.current = true;
    setSigningIn(true);
    setSignInError('');
    try {
      sessionStorage.removeItem('genfactory.oauth');
      const { keycloak } = await api.config();
      const state = crypto.randomUUID();
      const redirectUri = `${location.origin}/auth/callback`;
      sessionStorage.setItem(
        'genfactory.oauth',
        JSON.stringify({
          state,
          createdAt: Date.now(),
          redirectUri,
          templateId: templateIdFromPath(location.pathname),
          topUp:
            /^\/account\/?$/i.test(location.pathname) &&
            new URLSearchParams(location.search).has(creditsBuyParam)
              ? { search: location.search, hash: location.hash }
              : undefined,
        }),
      );
      const url = new URL(
        `${keycloak.url.replace(/\/$/, '')}/realms/${encodeURIComponent(keycloak.realm)}/protocol/openid-connect/auth`,
      );
      url.search = new URLSearchParams({
        client_id: keycloak.clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid',
        state,
        theme: 'genfactory',
      }).toString();
      location.assign(url.href);
    } catch {
      try {
        sessionStorage.removeItem('genfactory.oauth');
      } catch {
        /* Storage may be unavailable. */
      }
      setSignInError('Не удалось открыть вход. Проверьте подключение и попробуйте снова.');
    } finally {
      signInStarted.current = false;
      setSigningIn(false);
    }
  };
  const signOut = async () => {
    const token = sessionService.getTokens();
    const idToken = token?.id;
    setSession(null);
    changeSession(null);
    sessionStorage.removeItem('genfactory.idToken');
    sessionStorage.removeItem('genfactory.oauth');
    client.clear();
    // Finish both sessions: a failed API logout must not leave browser SSO active.
    const [config] = await Promise.all([api.config(), api.logout(token?.refresh).catch(() => undefined)]);
    const { keycloak } = config;
    const url = new URL(
      `${keycloak.url.replace(/\/$/, '')}/realms/${encodeURIComponent(keycloak.realm)}/protocol/openid-connect/logout`,
    );
    url.search = new URLSearchParams({
      client_id: keycloak.clientId,
      post_logout_redirect_uri: `${location.origin}/account`,
      ...(idToken ? { id_token_hint: idToken } : {}),
    }).toString();
    location.assign(url.href);
  };
  const financeAccess = {
    pricing: permissions.has(session, ResourceType.BILLING_RULE, ResourceScope.LIST),
    rates: permissions.has(session, ResourceType.COIN_RATE, ResourceScope.LIST),
    credits:
      permissions.has(session, ResourceType.COIN_BALANCE, ResourceScope.EDIT) &&
      permissions.has(session, ResourceType.COIN_BALANCE, ResourceScope.READ) &&
      permissions.has(session, ResourceType.USER, ResourceScope.READ) &&
      permissions.has(session, ResourceType.USER, ResourceScope.SEARCH),
  };
  return (
    <Context.Provider
      value={{
        session,
        groups,
        financeAccess,
        canViewFinance: Object.values(financeAccess).some(Boolean),
        canViewStatistics: permissions.has(session, ResourceType.PAYMENT_TRANSACTION, ResourceScope.LIST),
        permissionAccessLoading: !!session && gnosisAccess.isPending,
        permissionAccessError: gnosisAccess.error,
        canEditTemplates: templateAccess.data?.canEditTemplates === true,
        isCanTopUp: templateAccess.data?.isCanTopUp === true,
        templateAccessLoading: !!session && templateAccess.isPending,
        templateAccessError: templateAccess.error,
        hasPermission: (name, scope) => permissions.has(session, name, scope),
        user: query.data?.user,
        balances: query.data?.balances || {},
        loading: !!session && query.isPending,
        error: query.error,
        signIn,
        signInError,
        signingIn,
        signOut,
        acceptSession,
        refresh: async () => {
          const result = await query.refetch();
          return !result.isError;
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useAuth(): IAuth {
  const value = useContext(Context);
  if (!value) throw new Error('AuthProvider missing');
  return value;
}
