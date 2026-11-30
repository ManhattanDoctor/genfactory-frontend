import './template-chip.css';

type Props = {
  text: string;
  disabled?: boolean;
  onClick: () => void;
  removeLabel?: string;
};

export function TemplateChip({ text, disabled, onClick, removeLabel }: Props) {
  if (!removeLabel) {
    return (
      <button type="button" className="template-chip" disabled={disabled} onClick={onClick}>
        {text}
      </button>
    );
  }
  return (
    <span className="template-chip">
      {text}
      <button
        type="button"
        className="template-chip-remove"
        disabled={disabled}
        onClick={onClick}
        aria-label={removeLabel}
      >
        ×
      </button>
    </span>
  );
}
