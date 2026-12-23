import './details-toggle.css';

type DetailsAction = { id: number; onClick: () => void } & (
  | { dialog: true; expanded?: never; controls?: never }
  | { dialog?: false; expanded: boolean; controls: string }
);

export function DetailsToggle({ id, expanded, controls, dialog, onClick }: DetailsAction) {
  return (
    <button
      type="button"
      className="transaction-hit"
      aria-label={'Детали операции №' + id}
      aria-haspopup={dialog ? 'dialog' : undefined}
      aria-expanded={expanded}
      aria-controls={controls}
      onClick={onClick}
    />
  );
}
