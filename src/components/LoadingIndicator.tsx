import type { ReactNode } from 'react';

export function LoadingIndicator({ label, centered = false }: { label: string; centered?: boolean }) {
  const spinner = <span className="spinner" role="status" aria-label={label} />;
  return centered ? <span className="loading-region">{spinner}</span> : spinner;
}

export function LoadingButtonLabel({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <span className="loading-button-label">
      <span style={{ opacity: busy ? 0 : undefined }}>{children}</span>
      {busy && <span className="spinner" aria-hidden="true" />}
    </span>
  );
}
