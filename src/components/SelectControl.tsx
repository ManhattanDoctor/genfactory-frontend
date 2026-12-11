import type { ComponentProps, ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
function SelectFrame({
  leading,
  className = '',
  children,
}: {
  leading?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`select-control ${leading ? 'with-leading' : ''} ${className}`}>
      {leading && (
        <span className="select-leading" aria-hidden="true">
          {leading}
        </span>
      )}
      {children}
      <ChevronDown className="select-chevron" size={16} aria-hidden="true" />
    </div>
  );
}

export function SelectControl({
  leading,
  className,
  children,
  ...props
}: ComponentProps<'select'> & { leading?: ReactNode }) {
  return (
    <SelectFrame leading={leading} className={className}>
      <select {...props}>{children}</select>
    </SelectFrame>
  );
}

export function DateControl(props: Omit<ComponentProps<'input'>, 'type'>) {
  return (
    <SelectFrame className="date-control">
      <input {...props} type="date" />
    </SelectFrame>
  );
}

export function SelectDialogButton(props: ComponentProps<'button'>) {
  return (
    <SelectFrame>
      <button {...props} type="button" aria-haspopup="dialog" />
    </SelectFrame>
  );
}
