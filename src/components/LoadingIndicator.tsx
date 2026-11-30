import type { ReactNode } from 'react';

export function LoadingIndicator({ label }: { label: string }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

export function LoadingButtonLabel({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <span className="loading-button-label">
      <span style={{ opacity: busy ? 0 : undefined }}>{children}</span>
      {busy && <span className="spinner" aria-hidden="true" />}
    </span>
  );
}
