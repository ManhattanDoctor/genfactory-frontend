import { LoadingIndicator } from '../../components/LoadingIndicator';
import { LoadError } from '../../components/LoadError';
import { useEffect, useId, useRef, useState } from 'react';

interface Checkout {
  render(id: string): Promise<void>;
  destroy(): void;
}
type WidgetConstructor = new (options: {
  confirmation_token: string;
  return_url: string;
  customization: {
    colors: { background: string; control_primary: string; control_primary_content: string };
  };
  error_callback: () => void;
}) => Checkout;

declare global {
  interface Window {
    YooMoneyCheckoutWidget?: WidgetConstructor;
  }
}

let loading: Promise<WidgetConstructor> | undefined;
function loadWidget() {
  if (window.YooMoneyCheckoutWidget) return Promise.resolve(window.YooMoneyCheckoutWidget);
  return (loading ??= new Promise<WidgetConstructor>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      script.remove();
      loading = undefined;
      reject(new Error('Не удалось загрузить форму ЮKassa.'));
    };
    script.src = 'https://yookassa.ru/checkout-widget/v1/checkout-widget.js';
    script.onload = () => (window.YooMoneyCheckoutWidget ? resolve(window.YooMoneyCheckoutWidget) : fail());
    script.onerror = fail;
    document.head.append(script);
  }));
}

export function PaymentWidget({ token, orderId }: { token: string; orderId: string }) {
  const id = 'payment-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const container = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const element = container.current!;
    let active = true;
    setState('loading');
    let timer: number | undefined;
    // The widget adjusts its height several times while loading payment methods.
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        observer.disconnect();
        if (active) setState('ready');
      }, 200);
    });
    let widget: Checkout | undefined;
    const dispose = () => {
      active = false;
      observer.disconnect();
      window.clearTimeout(timer);
      const current = widget;
      widget = undefined;
      current?.destroy();
    };
    const fail = () => {
      if (!active) return;
      dispose();
      setState('failed');
    };
    const url = new URL('/account', location.origin);
    url.searchParams.set('payment', orderId);
    void loadWidget()
      .then(async (Widget) => {
        if (!active) return;
        const theme = getComputedStyle(element);
        widget = new Widget({
          confirmation_token: token,
          return_url: url.href,
          error_callback: fail,
          customization: {
            colors: {
              background: theme.getPropertyValue('--raised').trim(),
              control_primary: theme.getPropertyValue('--gf-accent').trim(),
              control_primary_content: theme.getPropertyValue('--gf-accent-ink').trim(),
            },
          },
        });
        if (!active) return dispose();
        await widget.render(id);
        if (active) observer.observe(element);
      })
      .catch(fail);
    return dispose;
  }, [id, token, orderId, attempt]);
  return (
    <>
      <div className="payment-widget" data-state={state}>
        <div ref={container} id={id} />
      </div>
      {state === 'loading' && <LoadingIndicator centered label="Загружаем форму оплаты" />}
      {state === 'failed' && (
        <LoadError title="Не удалось открыть форму ЮKassa" onRetry={() => setAttempt(attempt + 1)} />
      )}
    </>
  );
}
