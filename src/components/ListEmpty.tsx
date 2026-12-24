import type { ReactElement, ReactNode } from 'react';

interface ListEmptyProps {
  title: string;
  children?: ReactNode;
}

export function ListEmpty({ title, children }: ListEmptyProps): ReactElement {
  return (
    <div className="empty-state list-empty" role="status">
      <h2>{title}</h2>
      {children}
    </div>
  );
}
