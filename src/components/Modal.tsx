import './modal-footer.css';
import { createPortal } from 'react-dom';
import { useEffect, useRef, useId, type ReactNode, type ReactElement } from 'react';
import { X } from 'lucide-react';
export function Dialog({
  open = true,
  onClose,
  children,
  swipeToClose = false,
  allowExternalOverlay = false,
  ...attributes
}: {
  open?: boolean;
  swipeToClose?: boolean;
  allowExternalOverlay?: boolean;
  onClose: () => void;
  children: ReactNode;
  className: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
}): ReactElement {
  const ref = useRef<HTMLDialogElement>(null);
  const touch = useRef<{ x: number; y: number } | undefined>(undefined);
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.autofocus = !dialog.querySelector('[autofocus]');
    // A native modal makes sibling frames such as bank authentication inert.
    const root = allowExternalOverlay ? document.getElementById('root') : null;
    const wasInert = root?.inert;
    if (allowExternalOverlay) {
      if (root) root.inert = true;
      dialog.show();
    } else dialog.showModal();
    if (dialog.autofocus && document.activeElement !== dialog) dialog.focus({ preventScroll: true });
    return () => {
      dialog.close();
      if (root) root.inert = !!wasInert;
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open, allowExternalOverlay]);
  useEffect(() => {
    if (!allowExternalOverlay || !open) return;
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (event.target !== document.body && !ref.current?.contains(event.target as Node)) return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [allowExternalOverlay, open, onClose]);
  const content = (
    <dialog
      ref={ref}
      {...attributes}
      onTouchStart={(event) => {
        touch.current = undefined;
        if (!swipeToClose || event.touches.length !== 1 || event.currentTarget.scrollTop > 0) return;
        for (
          let node = event.target as HTMLElement;
          node && node !== event.currentTarget;
          node = node.parentElement!
        ) {
          if (node.scrollTop > 0) return;
        }
        const { clientX: x, clientY: y } = event.touches[0];
        touch.current = { x, y };
      }}
      onTouchCancel={() => {
        touch.current = undefined;
      }}
      onTouchEnd={(event) => {
        const start = touch.current;
        touch.current = undefined;
        if (!start || event.touches.length) return;
        const { clientX, clientY } = event.changedTouches[0];
        const distance = clientY - start.y;
        if (distance >= 48 && distance > Math.abs(clientX - start.x)) onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {children}
    </dialog>
  );
  if (!allowExternalOverlay || !open) return content;
  return createPortal(
    <div
      className="modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {content}
    </div>,
    document.body,
  );
}

export function CloseButton({
  onClose,
  className,
  disabled,
}: {
  onClose: () => void;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={className ? `icon-button ${className}` : 'icon-button'}
      onClick={onClose}
      disabled={disabled}
      aria-label="Закрыть"
    >
      <X size={20} />
    </button>
  );
}

export function Modal({
  title,
  children,
  onClose,
  closeDisabled = false,
  wide = false,
  open = true,
  headerActions,
  hideHeader = false,
  className = '',
  swipeToClose = false,
  allowExternalOverlay = false,
}: {
  className?: string;
  title: string;
  children: ReactNode;
  onClose: () => void;
  closeDisabled?: boolean;
  wide?: boolean;
  open?: boolean;
  headerActions?: ReactNode;
  swipeToClose?: boolean;
  allowExternalOverlay?: boolean;
  hideHeader?: boolean;
}): ReactElement {
  const titleId = useId();
  const close = () => {
    if (!closeDisabled) onClose();
  };
  const closeButton = (
    <CloseButton
      disabled={closeDisabled}
      className={hideHeader ? 'modal-close' : undefined}
      onClose={onClose}
    />
  );
  return (
    <Dialog
      open={open}
      swipeToClose={swipeToClose}
      allowExternalOverlay={allowExternalOverlay}
      onClose={close}
      aria-labelledby={hideHeader ? undefined : titleId}
      aria-label={hideHeader ? title : undefined}
      className={`modal ${wide ? 'wide' : ''} ${className}`}
    >
      {hideHeader ? (
        closeButton
      ) : (
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <div className="modal-head-actions">
            {headerActions}
            {closeButton}
          </div>
        </div>
      )}
      {children}
    </Dialog>
  );
}

export function ModalFooter({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}): ReactElement {
  return <footer className={`modal-footer ${className}`}>{children}</footer>;
}
