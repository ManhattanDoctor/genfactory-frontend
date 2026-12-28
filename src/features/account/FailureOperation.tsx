import { ShieldAlert } from 'lucide-react';
import { DetailsToggle } from '../../components/DetailsToggle';
import { PreviewPlaceholder } from '../../components/FilePlaceholder';
import type { TaskFailure, ManagementTaskFailure } from '../../lib/types';
import { modelTitle } from '../catalog/presentation';

export const failureTitles: Record<TaskFailure['reason'], string> = {
  CONTENT_MODERATION: 'Отклонено модерацией',
  VIDEO_CONTENT_MODERATION: 'Отклонено модерацией',
  CONTENT_SIMILARITY: 'Совпадение с существующим контентом',
  ADULT_CONTENT_RESTRICTED: 'Ограничение контента для взрослых',
  EMPTY_RESULT: 'Модель не вернула результат',
  SAVE_FAILED: 'Не удалось сохранить результат',
  PROVIDER_ERROR: 'Ошибка генерации',
  CANCELLED: 'Генерация остановлена',
};

export function failureModel(item: TaskFailure | ManagementTaskFailure) {
  return modelTitle({ reference: { provider: '', model: item.model }, name: item.model });
}

export function failureStatus(item: TaskFailure | ManagementTaskFailure) {
  return item.reason === 'CANCELLED' ? 'Отменено' : 'Без списания';
}

export function FailureOperation({
  item,
  onOpen,
  owner,
  date,
}: {
  item: TaskFailure | ManagementTaskFailure;
  onOpen?: () => void;
  owner?: string;
  date?: string;
}) {
  const title = failureTitles[item.reason];
  const model = failureModel(item);
  const type = item.type === 'VIDEO' ? 'Видео' : item.type === 'IMAGE' ? 'Изображение' : 'Генерация';
  return (
    <li className="transaction-row">
      <div className="transaction-main">
        {onOpen && <DetailsToggle id={item.id} dialog onClick={onOpen} />}
        <div className="transaction-preview">
          <PreviewPlaceholder icon={ShieldAlert} label={type} />
        </div>
        <div className="transaction-info">
          <div>
            <h3>{title}</h3>
            <p className="small muted">
              {type} · {model}
            </p>
            <p className="small muted">
              <time dateTime={item.createdDate}>
                {date ?? new Date(item.createdDate).toLocaleString('ru-RU')}
              </time>
            </p>
            {owner && <p className="small muted">{owner}</p>}
          </div>
        </div>
        <div className="transaction-amount">
          <strong>{failureStatus(item)}</strong>
        </div>
      </div>
    </li>
  );
}
