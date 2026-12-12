import { lazy, Suspense, type ComponentProps } from 'react';
import { LoadingIndicator } from '../../components/LoadingIndicator';

const PaymentDialog = lazy(() => import('./PaymentDialog').then((m) => ({ default: m.PaymentDialog })));

export function DeferredPaymentDialog(props: ComponentProps<typeof PaymentDialog>) {
  return (
    <Suspense fallback={<LoadingIndicator label="Загружаем окно оплаты" />}>
      <PaymentDialog {...props} />
    </Suspense>
  );
}
