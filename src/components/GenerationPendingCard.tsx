import type { ReactNode } from 'react';
import './generation-pending-card.css';

export function GenerationPendingCard({
  ratio,
  children,
  taskId,
}: {
  ratio: string;
  children: ReactNode;
  taskId?: string;
}) {
  return (
    <div
      className="image-result-pending"
      data-task-id={taskId}
      role="status"
      style={{ aspectRatio: ratio.replace(':', ' / ') }}
    >
      <span className="img-spin" aria-hidden="true" />
      {children}
    </div>
  );
}
