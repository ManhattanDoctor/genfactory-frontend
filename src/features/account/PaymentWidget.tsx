import { useEffect, useId, useState } from 'react';

interface Checkout {
  render(id: string): Promise<void>;
  destroy(): void;
}
type WidgetConstructor = new (options: {
  confirmation_token: string;
  return_url: string;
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
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let widget: Checkout | undefined;
    const fail = () => {
      if (active) setFailed(true);
    };
    const url = new URL('/account', location.origin);
    url.searchParams.set('payment', orderId);
    void loadWidget()
      .then(async (Widget) => {
        if (!active) return;
        widget = new Widget({ confirmation_token: token, return_url: url.href, error_callback: fail });
        await widget.render(id);
      })
      .catch(fail);
    return () => {
      active = false;
      widget?.destroy();
    };
  }, [id, token, orderId, attempt]);
  return (
    <>
      <div id={id} />
      {failed && (
        <div className="inline-error" role="alert">
          Не удалось открыть форму ЮKassa.{' '}
          <button
            className="button"
            onClick={() => {
              setFailed(false);
              setAttempt(attempt + 1);
            }}
          >
            Повторить
          </button>
        </div>
      )}
    </>
  );
}
