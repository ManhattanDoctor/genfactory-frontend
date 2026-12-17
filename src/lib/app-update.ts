declare const __APP_BUILD_ID__: string;
export const WORKER_PATH = '/genfactory-sw.js';
const ACTIVATION_TIMEOUT_MS = 4000;
export function canUseUpdateWorker(production: boolean, location: Pick<Location, 'hostname' | 'protocol'>) {
  const host = location.hostname.toLowerCase();
  return (
    production &&
    location.protocol === 'https:' &&
    host !== 'localhost' &&
    !host.endsWith('.localhost') &&
    !/^127\./.test(host) &&
    !['[::1]', '::1', '0.0.0.0'].includes(host)
  );
}
export function watchAppUpdate(onAvailable: (available: boolean) => void, onReload: () => void) {
  let registration: ServiceWorkerRegistration | undefined;
  let stopped = false;
  let activationTimer: ReturnType<typeof setTimeout> | undefined;
  const reload = () => {
    clearTimeout(activationTimer);
    activationTimer = undefined;
    onReload();
  };
  // A fresh tab can already run the waiting build while an older tab keeps the controller alive.
  const currentWorker = () => {
    if (!registration || registration.installing || !navigator.serviceWorker.controller) return;
    return registration.waiting ?? registration.active;
  };
  const inspect = () => {
    if (!stopped) currentWorker()?.postMessage({ type: 'GENFACTORY_VERSION' });
  };
  const controllerChanged = () => {
    if (activationTimer !== undefined) reload();
    else inspect();
  };
  const version = (event: MessageEvent) => {
    if (event.data?.type !== 'GENFACTORY_VERSION' || event.source !== currentWorker()) return;
    if (typeof event.data.version === 'string' && event.data.version)
      onAvailable(event.data.version !== __APP_BUILD_ID__);
  };
  const check = () => {
    if (document.visibilityState !== 'visible' || !navigator.onLine) return;
    void registration
      ?.update()
      .then(inspect)
      .catch(() => {});
  };
  const updateFound = () => {
    const worker = registration?.installing;
    worker?.addEventListener('statechange', () => {
      if (!stopped && worker.state === 'installed') inspect();
    });
  };
  navigator.serviceWorker.addEventListener('controllerchange', controllerChanged);
  navigator.serviceWorker.addEventListener('message', version);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('online', check);
  const timer = setInterval(check, 60_000);
  void navigator.serviceWorker
    .register(WORKER_PATH, { scope: '/', updateViaCache: 'none' })
    .then((value) => {
      if (stopped) return;
      registration = value;
      registration.addEventListener('updatefound', updateFound);
      updateFound();
      check();
    })
    .catch(() => {});
  return {
    apply() {
      if (stopped || activationTimer !== undefined) return;
      const waiting = registration?.waiting;
      if (!waiting) {
        reload();
        return;
      }
      // The worker never intercepts fetches, so a normal reload can get the new build.
      activationTimer = setTimeout(reload, ACTIVATION_TIMEOUT_MS);
      try {
        waiting.postMessage({ type: 'GENFACTORY_ACTIVATE' });
      } catch {
        reload();
      }
    },
    dispose() {
      clearTimeout(activationTimer);
      stopped = true;
      clearInterval(timer);
      registration?.removeEventListener('updatefound', updateFound);
      navigator.serviceWorker.removeEventListener('controllerchange', controllerChanged);
      navigator.serviceWorker.removeEventListener('message', version);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
    },
  };
}
