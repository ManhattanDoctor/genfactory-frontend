import { ResourceType, ResourceScope } from '../../../.gnosis-client/Permission';
import { MessageAction } from '../../components/MessageAction';
import { templateIdFromPath, templateListPath } from '../templateRoute';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ActiveJobs } from '../../components/ActiveJobs';
import { useAuth } from '../../features/auth/AuthProvider';
import { formatBalance } from '../../lib/money';
import { icons } from './icons';
import { ConversationNavigation } from '../ConversationNavigation';

export const modes = [
  { icon: 'studio', to: '/chat', label: 'Студия контента', action: 'Создать в студии' },
  { icon: 'image', to: '/image', label: 'Изображения', action: 'Создать изображение' },
  { icon: 'video', to: '/video', label: 'Видео', action: 'Создать видео' },
] as const;

export function HomeShell({ children, title = 'GenFactory' }: { children: ReactNode; title?: string }) {
  const pathname = useLocation().pathname.replace(/\/+$/, '').toLowerCase() || '/';
  const activePath = templateIdFromPath(pathname) ? templateListPath : pathname;
  const auth = useAuth();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('gf-home-sidebar-collapsed') === '1');
  const [mobile, setMobile] = useState(() => matchMedia('(max-width:780px)').matches);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const query = matchMedia('(max-width:780px)');
    const change = () => {
      setMobile(query.matches);
      setOpen(false);
    };
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  useEffect(() => setOpen(false), [pathname]);
  const menuToggle = useRef<HTMLButtonElement>(null);
  const headerToggle = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (mobile && open) menuToggle.current?.focus({ preventScroll: true });
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      headerToggle.current?.focus({ preventScroll: true });
    }
  }, [mobile, open]);
  const toggle = (inMenu: boolean) => (
    <button
      ref={inMenu ? menuToggle : headerToggle}
      className="gf-sidebar-toggle"
      aria-expanded={mobile ? open : !collapsed}
      aria-label={
        mobile ? (open ? 'Закрыть меню' : 'Открыть меню') : collapsed ? 'Развернуть меню' : 'Свернуть меню'
      }
      onClick={() => {
        if (mobile) setOpen(!open);
        else {
          localStorage.setItem('gf-home-sidebar-collapsed', collapsed ? '0' : '1');
          setCollapsed(!collapsed);
        }
      }}
    >
      {icons.toggle}
    </button>
  );
  const nav = (icon: keyof typeof icons, to: string, label: string, meta?: ReactNode) => (
    <Link
      key={to}
      to={to}
      onClick={() => setOpen(false)}
      aria-label={label}
      aria-current={to === activePath ? 'page' : undefined}
      aria-describedby={to === '/account' && auth.user ? 'gf-account-balance' : undefined}
      className={'gf-nav-item' + (to === activePath ? ' gf-is-active' : '')}
    >
      <span className="gf-nav-icon">{icons[icon]}</span>
      <span className="gf-nav-label">{label}</span>
      {meta}
    </Link>
  );
  return (
    <div
      className="gf-home"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open && !e.defaultPrevented) {
          restoreFocus.current = true;
          setOpen(false);
        }
      }}
    >
      <a href="#main" className="skip-link">
        К содержимому
      </a>
      <div
        className={
          'gf-app' +
          (!mobile && collapsed ? ' gf-is-sidebar-collapsed' : '') +
          (open ? ' gf-is-sidebar-open' : '')
        }
      >
        <div className="gf-overlay" onClick={() => setOpen(false)} />
        <aside
          className="gf-sidebar"
          aria-label="Основное меню"
          aria-hidden={mobile && !open}
          inert={mobile && !open}
        >
          <div className="gf-sidebar-top">
            {toggle(true)}
            <Link
              to="/"
              className="gf-sidebar-brand"
              aria-label="GenFactory — главная"
              onClick={() => setOpen(false)}
            >
              GenFactory
            </Link>
          </div>
          <nav className="gf-nav" aria-label="Основное меню">
            <div className="gf-nav-section">
              {nav('home', '/', 'Главная')}
              {modes.map((m) =>
                m.to === '/chat' && auth.user ? (
                  <ConversationNavigation
                    key={auth.user.id}
                    path="/chat"
                    tag="content-studio"
                    label="Студии контента"
                    menuVisible={mobile ? open : !collapsed}
                    onNavigate={() => setOpen(false)}
                  >
                    {nav(m.icon, m.to, m.label)}
                  </ConversationNavigation>
                ) : (
                  nav(m.icon, m.to, m.label)
                ),
              )}
            </div>
            <div className="gf-nav-divider" />
            <div className="gf-nav-section">
              {nav('library', '/library', 'Библиотека')}
              {nav('history', '/artifacts', 'История')}
            </div>
            {(auth.canEditTemplates ||
              auth.canGrantCredits ||
              auth.canViewPricing ||
              auth.canViewStatistics ||
              auth.hasPermission(ResourceType.ACTION, ResourceScope.LIST)) && (
              <>
                <div className="gf-nav-divider" />
                <div className="gf-nav-section" role="group" aria-label="Администрирование">
                  <div className="gf-nav-section-title">Администрирование</div>
                  {auth.canEditTemplates && nav('templates', '/admin/templates', 'Шаблоны')}
                  {auth.hasPermission(ResourceType.ACTION, ResourceScope.LIST) &&
                    nav('history', '/admin/actions', 'Журнал действий')}
                  {auth.canViewStatistics && nav('statistics', '/admin/statistics', 'Аналитика')}
                  {auth.canViewPricing && nav('wallet', '/admin/pricing', 'Ценообразование')}
                  {auth.canGrantCredits && nav('wallet', '/admin/credits', 'Выдача кредитов')}
                </div>
              </>
            )}
          </nav>
          <div className="gf-sidebar-foot">
            {auth.user ? (
              <ActiveJobs
                renderTrigger={(status, label, show) => (
                  <button className="gf-nav-item" aria-label={label} onClick={show}>
                    <span className="gf-nav-icon">{icons.jobs}</span>
                    <span className="gf-nav-label">Работы</span>
                    <span className="gf-nav-badge">{status}</span>
                  </button>
                )}
              />
            ) : (
              <button
                className="gf-nav-item"
                aria-label="Войти, чтобы посмотреть работы"
                disabled={auth.signingIn}
                onClick={() => void auth.signIn()}
              >
                <span className="gf-nav-icon">{icons.jobs}</span>
                <span className="gf-nav-label">Работы</span>
                <span className="gf-nav-badge">0</span>
              </button>
            )}
            {nav(
              'account',
              '/account',
              'Мой аккаунт',
              <span
                className={auth.user ? 'gf-account-meta gf-account-balance' : 'gf-account-meta'}
                id={auth.user ? 'gf-account-balance' : undefined}
              >
                {auth.user
                  ? auth.error
                    ? '—'
                    : formatBalance(auth.balances.RUB ?? '0', 'RUB') + ' GF'
                  : 'Войти'}
              </span>,
            )}
          </div>
        </aside>
        <div className="gf-main" aria-hidden={mobile && open} inert={mobile && open}>
          <div className="gf-mobile-bar">
            {mobile && toggle(false)}
            <span className="gf-mobile-title">{title}</span>
            {pathname === '/chat' && <span id="studio-mobile-actions" />}
          </div>
          <main id="main" className={pathname === '/' ? 'gf-main-scroll' : 'gf-section-main'}>
            {auth.signInError && (
              <p role="alert">
                {auth.signInError}{' '}
                <MessageAction onClick={() => void auth.signIn()}>Повторить вход</MessageAction>
              </p>
            )}
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
