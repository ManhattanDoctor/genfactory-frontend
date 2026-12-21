import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import { maintenanceService } from '../lib/MaintenanceService';
import { AppUpdateNotice } from './AppUpdateNotice';
import { CloseButton, Dialog } from './Modal';
import { LoadingIndicator } from './LoadingIndicator';

const GenerationClosed = createContext(false);

export function useGenerationClosed(): boolean {
  return useContext(GenerationClosed);
}

export function MaintenanceNotice({ children }: { children: ReactNode }): ReactElement {
  const { report, interrupted } = useSyncExternalStore(
    maintenanceService.subscribe,
    maintenanceService.getSnapshot,
  );
  const closed = maintenanceService.isClosed(report);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => setDismissed(false), [closed]);
  return (
    <GenerationClosed.Provider value={closed || interrupted}>
      {children}
      {interrupted ? (
        <Dialog className="modal maintenance-dialog" aria-label="Обновляем сервис" onClose={() => undefined}>
          <div className="modal-head">
            <h2>Обновляем сервис</h2>
            <LoadingIndicator label="Проверяем подключение" />
          </div>
          <p className="muted">
            Не закрывайте вкладку. Как только связь восстановится, вы сможете продолжить с того же места.
          </p>
        </Dialog>
      ) : closed && !dismissed ? (
        <aside className="update-notice maintenance-notice" role="status" aria-label="Обновление сервиса">
          <div className="maintenance-heading">
            <strong>Генерации на паузе</strong>
            <CloseButton onClose={() => setDismissed(true)} />
          </div>
          <p className="small muted">
            Можно править черновик и смотреть историю. Отправка включится автоматически.
          </p>
        </aside>
      ) : (
        <AppUpdateNotice />
      )}
    </GenerationClosed.Provider>
  );
}
