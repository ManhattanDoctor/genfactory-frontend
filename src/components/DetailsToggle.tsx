import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import './details-toggle.css';

export function DetailsToggle({
  children,
  expanded,
  controls,
  onClick,
}: {
  children: ReactNode;
  expanded: boolean;
  controls: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="details-action"
      aria-expanded={expanded}
      aria-controls={controls}
      onClick={onClick}
    >
      {children}
      <ChevronDown size={14} aria-hidden />
    </button>
  );
}
