import './template-chip.css';

type Props = {
  text: string;
  disabled?: boolean;
  onClick: () => void;
  removeLabel?: string;
};

export function TemplateChip({ text, disabled, onClick, removeLabel }: Props) {
  return (
    <button
      type="button"
      className="template-chip"
      disabled={disabled}
      onClick={onClick}
      aria-label={removeLabel}
    >
      <span>{text}</span>
      {removeLabel && (
        <span className="template-chip-remove" aria-hidden="true">
          ×
        </span>
      )}
    </button>
  );
}
