import type { ReactNode } from 'react';
import './generation-pending-card.css';

export function GenerationPendingCard({ ratio, children }: { ratio: string; children: ReactNode }) {
  return (
    <div className="image-result-pending" role="status" style={{ aspectRatio: ratio.replace(':', ' / ') }}>
      <span className="img-spin" aria-hidden="true" />
      {children}
    </div>
  );
}
