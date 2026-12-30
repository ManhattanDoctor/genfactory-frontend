import { formatNumber } from '../../lib/formatNumber';
import { useEffect, useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import type { IConversationMessage, IPagination } from '../../lib/types';
import type { ConversationQueue } from './ConversationQueue';

export function StudioQueuePanel({
  queue,
  history,
}: {
  queue: ConversationQueue;
  history?: IPagination<IConversationMessage>;
}) {
  const { waiting, sending, pause } = useSyncExternalStore(queue.subscribe, queue.snapshot);
  useEffect(() => {
    if (sending && pause && history) void queue.checkHistory(history);
  }, [queue, sending, pause, history]);
  if (!pause && !waiting.length) return null;
  return (
    <section className="cw-queue" aria-label="Очередь запросов">
      {waiting.length > 0 && (
        <>
          <strong>В очереди · {formatNumber(waiting.length)}</strong>
          <ol className="cw-queue-list">
            {waiting.map((item, index) => (
              <li className="cw-queue-row" key={item.id}>
                <span className="cw-queue-position" aria-hidden="true">
                  {formatNumber(index + 1)}
                </span>
                <span className="cw-queue-title">{item.title}</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Убрать из очереди: ${item.title}`}
                  onClick={() => queue.remove(item.id)}
                >
                  <X size={16} />
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
      {pause && (
        <div className="cw-queue-notice">
          <div role="status">
            <p>{pause}</p>
            {sending && (
              <p className="cw-queue-title" title={sending.title}>
                {sending.title}
              </p>
            )}
          </div>
          <div className="as-actions">
            <button type="button" className="button" onClick={() => queue.resume()}>
              {sending ? 'Пропустить запрос' : waiting.length ? 'Продолжить очередь' : 'Закрыть'}
            </button>
            {sending && (
              <button type="button" className="button primary" onClick={() => void queue.checkHistory()}>
                Сверить с историей
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
