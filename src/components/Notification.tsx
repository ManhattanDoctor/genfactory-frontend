import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface Notice {
  message: string;
  action?: { label: string; onClick: () => void };
}

const eventName = 'genfactory:notification';
const dismissEvent = 'genfactory:dismiss-notification';

export function showNotification(message: string, action?: Notice['action']): () => void {
  const notice: Notice = { message, action };
  if (message) window.dispatchEvent(new CustomEvent(eventName, { detail: notice }));
  return () => window.dispatchEvent(new CustomEvent(dismissEvent, { detail: notice }));
}

export function Notification() {
  const element = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState<Notice>();
  useEffect(() => {
    const show = (event: Event) => setNotice((event as CustomEvent<Notice>).detail);
    const dismiss = (event: Event) =>
      setNotice((current) => (current === (event as CustomEvent<Notice>).detail ? undefined : current));
    window.addEventListener(eventName, show);
    window.addEventListener(dismissEvent, dismiss);
    return () => {
      window.removeEventListener(eventName, show);
      window.removeEventListener(dismissEvent, dismiss);
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    element.current?.showPopover();
    const timer = window.setTimeout(() => setNotice(undefined), notice.action ? 8000 : 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  return (
    <div ref={element} className="app-toast" popover="manual">
      <span role="status" aria-live="polite">
        {notice.message}
      </span>
      {notice.action && (
        <button
          type="button"
          className="text-button"
          onClick={() => {
            setNotice(undefined);
            notice.action?.onClick();
          }}
        >
          {notice.action.label}
        </button>
      )}
      <button
        type="button"
        className="icon-button"
        aria-label="Закрыть уведомление"
        onClick={() => setNotice(undefined)}
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
