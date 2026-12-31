import { Bell, CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';

export const deliveryStatuses = {
  PENDING: 'В очереди',
  SENDING: 'Отправляется',
  SENT: 'Отправлено',
  FAILED: 'Не отправлено',
  SKIPPED: 'Пропущено',
};

export const notificationLevels: Record<number, string> = {
  1: 'Подробный журнал',
  2: 'Отладка',
  3: 'Информация',
  4: 'Предупреждение',
  5: 'Ошибка',
};

export interface NotificationItem {
  id: number;
  message: string;
  createdDate: string;
  sentDate: string | null;
  attempts: number;
  status: keyof typeof deliveryStatuses;
  level: number;
}

export function notificationLabel(item: NotificationItem) {
  const resolved = item.message.startsWith('🟢 ');
  const title = item.message.split('\n', 1)[0].replace(/^(?:🟢|🔴|🟠) /u, '');
  const Icon = resolved
    ? CircleCheck
    : item.level === 5
      ? CircleAlert
      : item.level === 4
        ? TriangleAlert
        : Bell;
  return { title, Icon, resolved, label: resolved ? 'Восстановление' : notificationLevels[item.level] };
}
