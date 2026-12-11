import './load-error.css';

interface LoadErrorProps {
  title: string;
  detail?: string;
  action?: string;
  disabled?: boolean;
  onRetry: () => void;
}

export function LoadError({ title, detail, action = 'Повторить', disabled, onRetry }: LoadErrorProps) {
  return (
    <div className="load-error" role="alert">
      <h3>{title}</h3>
      {detail && <p>{detail}</p>}
      <button type="button" className="button" disabled={disabled} onClick={onRetry}>
        {action}
      </button>
    </div>
  );
}
