import './details-toggle.css';

type DetailsAction = { id: number | string; label?: string; onClick: () => void } & (
  | { dialog: true; expanded?: never; controls?: never }
  | { dialog?: false; expanded: boolean; controls: string }
);

export function DetailsToggle({ id, label, expanded, controls, dialog, onClick }: DetailsAction) {
  return (
    <button
      type="button"
      className="transaction-hit"
      aria-label={label ?? 'Детали операции №' + id}
      aria-haspopup={dialog ? 'dialog' : undefined}
      aria-expanded={expanded}
      aria-controls={controls}
      onClick={onClick}
    />
  );
}
