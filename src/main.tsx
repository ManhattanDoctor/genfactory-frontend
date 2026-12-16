import './lib/transport-polyfills';
import { retryQuery } from './lib/api';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LoadingIndicator } from './components/LoadingIndicator';
import { App } from './app/App';
import { RealtimeProvider } from './features/realtime/RealtimeProvider';
import { AuthProvider } from './features/auth/AuthProvider';
import '@fontsource-variable/inter';
import '@fontsource-variable/manrope';
import './styles/global.css';
import './styles/shell.css';
import './styles/visual-polish.css';
const HealthPage = React.lazy(() =>
  import('./features/health/HealthPage').then((module) => ({ default: module.HealthPage })),
);

const client = new QueryClient({
  defaultOptions: {
    queries: { retry: retryQuery, staleTime: 30_000, refetchOnWindowFocus: false },
    mutations: { retry: false },
  },
});
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={client}>
      {/^\/health\/?$/.test(location.pathname) ? (
        <React.Suspense fallback={<LoadingIndicator centered label="Загрузка" />}>
          <HealthPage />
        </React.Suspense>
      ) : (
        <BrowserRouter>
          <AuthProvider>
            <RealtimeProvider>
              <App />
            </RealtimeProvider>
          </AuthProvider>
        </BrowserRouter>
      )}
    </QueryClientProvider>
  </React.StrictMode>,
);
