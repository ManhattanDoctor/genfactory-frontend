import type { ComponentProps, ReactNode } from 'react';
import { TemplateMedia } from './TemplateMedia';

interface Props {
  item?: ComponentProps<typeof TemplateMedia>['item'];
  aspectRatio: string;
  title: string;
  action: string;
  label: string;
  disabled?: boolean;
  fallback?: ReactNode;
  onOpen: () => void;
}

export function FeedPreview({ item, aspectRatio, title, action, label, disabled, fallback, onOpen }: Props) {
  return (
    <button
      type="button"
      className="feed-preview"
      style={{ aspectRatio }}
      aria-label={label}
      disabled={disabled}
      onClick={onOpen}
    >
      {item ? <TemplateMedia key={item.src} item={item} /> : fallback}
      <span className="card-overlay">
        <span className="card-title">{title}</span>
        <span className="card-cta">{action}</span>
      </span>
    </button>
  );
}
