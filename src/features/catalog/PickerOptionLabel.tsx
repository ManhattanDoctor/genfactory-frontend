import type { ReactNode } from 'react';

export function PickerOptionLabel({
  title,
  summary,
  children,
}: {
  title: string;
  summary?: string;
  children?: ReactNode;
}) {
  return (
    <span className="gf-model-copy">
      <span className="gf-model-heading">
        <span className="gf-model-name">{title}</span>
      </span>
      {summary && <small className="gf-model-summary picker-description">{summary}</small>}
      {children}
    </span>
  );
}
