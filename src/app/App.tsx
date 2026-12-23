import { ResourceType, ResourceScope } from '../../.gnosis-client/Permission';
import { DeferredPaymentDialog } from '../features/account/DeferredPaymentDialog';
import { customerSections } from './CustomerInfo';
import { Notification } from '../components/Notification';
import { LoadingIndicator } from '../components/LoadingIndicator';
import { templateIdFromPath, templateListPath } from './templateRoute';
import type { ReactElement } from 'react';
import { OpenConversation } from './OpenConversation';
import { MaintenanceNotice } from '../components/MaintenanceNotice';
import { topUpEvent, type SelectTeamPayer } from '../lib/topUp';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { HomeShell } from './home/HomeNavigation';
import './sections.css';
import { Home } from './Home';
import { Company } from './Company';
import { SignInRequired } from '../features/auth/SignInRequired';
const ContentStudio = lazy(() =>
  import('../features/content-studio/ContentStudio').then((m) => ({ default: m.ContentStudio })),
);
const Studio = lazy(() => import('../features/studio/Studio').then((m) => ({ default: m.Studio })));
const PromptStudio = lazy(() =>
  import('../features/prompt/PromptStudio').then((m) => ({ default: m.PromptStudio })),
);
const TextStudio = lazy(() =>
  import('../features/workspace/TextStudio').then((m) => ({ default: m.TextStudio })),
);
const AudioStudio = lazy(() =>
  import('../features/audio/AudioStudio').then((m) => ({ default: m.AudioStudio })),
);
const Templates = lazy(() =>
  import('../features/workspace/Templates').then((m) => ({ default: m.Templates })),
);
const Brand = lazy(() => import('../features/workspace/Brand').then((m) => ({ default: m.Brand })));
const Library = lazy(() => import('../features/library/Library').then((m) => ({ default: m.Library })));
const Artifacts = lazy(() => import('../features/library/Artifacts').then((m) => ({ default: m.Artifacts })));
const HistoryPage = lazy(() => import('../features/studio/History').then((m) => ({ default: m.History })));
const AccountTeamPage = lazy(() =>
  import('../features/account/AccountTeams').then((m) => ({ default: m.AccountTeamPage })),
);
const Account = lazy(() => import('../features/account/Account').then((m) => ({ default: m.Account })));
import { useAuth } from '../features/auth/AuthProvider';
const AuthCallback = lazy(() =>
  import('../features/auth/AuthCallback').then((m) => ({ default: m.AuthCallback })),
);
const ActionJournal = lazy(() => import('../features/account/ActionJournal'));
const AdminStatistics = lazy(() => import('../features/admin/AdminStatistics'));
const AdminTemplates = lazy(() => import('../features/admin/AdminTemplates'));
const AdminPricing = lazy(() => import('../features/admin/AdminPricing'));
const AdminCredits = lazy(() => import('../features/admin/AdminCredits'));
const privatePaths = new Set([
  '/admin/pricing',
  '/admin/credits',
  '/admin/actions',
  '/admin/statistics',
  '/admin/templates',
  '/artifacts',
  '/library',
  '/account',
  '/group/:id',
  '/history',
]);

function AccessError({ children }: { children: string }): ReactElement {
  return (
    <div className="empty-state access-error">
      <div className="error" role="alert">
        {children}
      </div>
    </div>
  );
}

export function App(): ReactElement {
  const auth = useAuth();
  const location = useLocation();
  const [payment, setPayment] = useState<{
    session: string;
    route: string;
    onSelectTeam?: SelectTeamPayer;
  }>();
  useEffect(() => {
    const open = (event: Event) => {
      if (auth.session)
        setPayment({
          session: auth.session,
          route: location.key,
          onSelectTeam: (event as CustomEvent<SelectTeamPayer>).detail,
        });
    };
    window.addEventListener(topUpEvent, open);
    return () => {
      window.removeEventListener(topUpEvent, open);
      setPayment(undefined);
    };
  }, [auth.session, location.key]);
  useEffect(() => {
    const section = location.hash && document.getElementById(location.hash.slice(1));
    if (location.pathname === '/account' && ['#teams', '#balance-history'].includes(location.hash)) {
      window.scrollTo(0, 0);
    } else if (section) section.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [location.pathname, location.search, location.hash]);
  const templateId = templateIdFromPath(location.pathname);
  const teamId = /^\/group\/([1-9]\d*)\/?$/i.exec(location.pathname)?.[1];
  const sections: Record<string, [string, ReactElement]> = {
    '/': ['GenFactory', <Home />],
    '/image': ['Изображения', <Studio key="image" kind="image" />],
    '/video': ['Видео', <Studio key="video" kind="video" />],
    '/chat': ['Студия контента', <ContentStudio key={auth.user?.id} />],
    '/artifacts': ['История', <Artifacts />],
    '/library': ['Библиотека', <Library />],
    '/admin/actions': [
      'Журнал действий',
      auth.permissionAccessLoading ? (
        <div className="empty-state">
          <LoadingIndicator label="Проверяем права доступа" />
        </div>
      ) : auth.hasPermission(ResourceType.ACTION, ResourceScope.LIST) && auth.session && auth.user ? (
        <ActionJournal key={auth.session} session={auth.session} userId={auth.user.id} />
      ) : (
        <AccessError>
          {auth.permissionAccessError
            ? 'Не удалось проверить права доступа.'
            : 'Нет доступа к журналу действий.'}
        </AccessError>
      ),
    ],
    '/admin/statistics': [
      'Аналитика',
      auth.permissionAccessLoading ? (
        <div className="empty-state">
          <LoadingIndicator label="Проверяем права доступа" />
        </div>
      ) : auth.canViewStatistics && auth.session && auth.user ? (
        <AdminStatistics key={auth.session} session={auth.session} userId={auth.user.id} />
      ) : (
        <AccessError>
          {auth.permissionAccessError ? 'Не удалось проверить права доступа.' : 'Нет доступа к аналитике.'}
        </AccessError>
      ),
    ],
    '/admin/pricing': [
      'Ценообразование',
      auth.permissionAccessLoading ? (
        <div className="empty-state">
          <LoadingIndicator label="Проверяем права доступа" />
        </div>
      ) : auth.canViewPricing && auth.session ? (
        <AdminPricing key={auth.session} session={auth.session} />
      ) : (
        <AccessError>Нет доступа к ценовым правилам.</AccessError>
      ),
    ],
    '/admin/credits': [
      'Выдача кредитов',
      auth.permissionAccessLoading ? (
        <div className="empty-state">
          <LoadingIndicator label="Проверяем права доступа" />
        </div>
      ) : auth.canGrantCredits && auth.session ? (
        <AdminCredits key={auth.session} session={auth.session} />
      ) : (
        <AccessError>
          {auth.permissionAccessError
            ? 'Не удалось проверить права доступа.'
            : 'Нет доступа к выдаче кредитов.'}
        </AccessError>
      ),
    ],
    '/admin/templates': [
      'Шаблоны',
      auth.templateAccessLoading ? (
        <div className="empty-state">
          <LoadingIndicator label="Проверяем права доступа" />
        </div>
      ) : auth.canEditTemplates ? (
        <AdminTemplates id={templateId} key={auth.session} session={auth.session!} />
      ) : (
        <AccessError>
          {auth.templateAccessError ? 'Не удалось проверить права доступа.' : 'Нет доступа к шаблонам.'}
        </AccessError>
      ),
    ],
    '/group/:id': [
      'Команда',
      auth.user && auth.session && teamId ? (
        <AccountTeamPage
          key={auth.session + ':' + teamId}
          id={Number(teamId)}
          userId={auth.user.id}
          session={auth.session}
        />
      ) : (
        <AccessError>Команда недоступна.</AccessError>
      ),
    ],
    '/account': ['Мой аккаунт', <Account />],
    ...customerSections,
    '/terms_of_use': ['Пользовательское соглашение', <Navigate replace to="/terms" />],
    '/delivery': ['Как получить результат', <Navigate replace to="/pricing#delivery" />],
    '/contacts': ['Контакты и реквизиты', <Navigate replace to="/company#contacts" />],
    '/company': ['О компании', <Company />],
  };
  const editors: Record<string, [string, ReactElement]> = {
    '/agent': ['Обсудить идею', <TextStudio mode="chat" />],
    '/prompt': ['Подготовить промпт', <PromptStudio />],
    '/script': ['Написать сценарий', <TextStudio mode="script" />],
    '/templates': ['Шаблоны', <Templates />],
    '/brand': ['Правила бренда', <Brand />],
    '/audio': ['Аудио', <AudioStudio />],
    '/history': ['Беседы', <HistoryPage />],
    '/open': ['Беседа', <OpenConversation />],
    '/auth/callback': ['Вход', <AuthCallback />],
  };
  const path = location.pathname.replace(/\/+$/, '').toLowerCase() || '/';
  const sectionPath = templateId ? templateListPath : teamId ? '/group/:id' : path;
  const section = sections[sectionPath];
  const [title, content] = section ||
    editors[path] || [
      'Страница не найдена',
      <div className="empty-state">
        <h1>Здесь пока нет кадра</h1>
        <p>Страница не найдена.</p>
        <Link className="button primary" to="/">
          Вернуться в студию
        </Link>
      </div>,
    ];
  const needsAccount = privatePaths.has(sectionPath) || (sectionPath === '/chat' && !!auth.session);
  const page = needsAccount && !auth.user ? <SignInRequired title={title} /> : content;
  return (
    <MaintenanceNotice>
      <HomeShell title={title}>
        <Suspense
          key={sectionPath}
          fallback={
            <div className="empty-state">
              <LoadingIndicator label="Загружаем раздел" />
            </div>
          }
        >
          {section ? (
            page
          ) : (
            <div className="studio-shell editor-section">
              <div className="route-view" key={path}>
                {page}
              </div>
            </div>
          )}
        </Suspense>
        <Notification />
      </HomeShell>
      {auth.user && auth.session && payment?.session === auth.session && payment.route === location.key && (
        <DeferredPaymentDialog
          userId={auth.user.id}
          session={auth.session}
          returnedId={null}
          onSelectTeam={payment.onSelectTeam}
          onClose={() => setPayment(undefined)}
        />
      )}
    </MaintenanceNotice>
  );
}
