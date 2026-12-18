import { MaintenanceStatus, type IMaintenance } from '../../.gnosis-client/api/config/IMaintenance';
import type { MaintenanceSocketClient } from '../features/realtime/MaintenanceSocketClient';
import { api } from './api';
import { getGnosisApiUrl } from './runtimeConfig';

interface IMaintenanceState {
  report: IMaintenance;
  interrupted: boolean;
}

export class MaintenanceService {
  private static readonly STORAGE_KEY = 'genfactory.maintenance';
  private readonly listeners = new Set<() => void>();
  private state = this.restore();
  private socket?: MaintenanceSocketClient;
  private generation = 0;

  public getSnapshot = (): IMaintenanceState => this.state;

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      const current = ++this.generation;
      window.addEventListener('genfactory:maintenance', this.onClosed);
      void Promise.resolve().then(() => this.start(current));
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size) return;
      this.generation++;
      window.removeEventListener('genfactory:maintenance', this.onClosed);
      this.socket?.destroy();
      this.socket = undefined;
    };
  };

  public isClosed(report: IMaintenance): boolean {
    return report.status === MaintenanceStatus.MAINTENANCE;
  }

  public scheduledTime(report: IMaintenance): string | undefined {
    if (report.status !== MaintenanceStatus.SCHEDULED || !report.startsAt) return;
    const time = new Date(report.startsAt);
    if (!Number.isFinite(time.getTime())) return;
    return time.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  private async start(current: number): Promise<void> {
    if (current !== this.generation) return;
    let received = false;
    void api
      .config()
      .then(({ maintenance }) => {
        if (!received && current === this.generation)
          this.update(maintenance ?? { status: MaintenanceStatus.AVAILABLE });
      })
      .catch(() => {
        if (!received && current === this.generation) this.onInterrupted();
      });
    try {
      const [base, { MaintenanceSocketClient }] = await Promise.all([
        getGnosisApiUrl(),
        import('../features/realtime/MaintenanceSocketClient'),
      ]);
      if (current !== this.generation) return;
      this.socket = new MaintenanceSocketClient(
        new URL(base, location.origin).origin,
        (report) => {
          if (current !== this.generation) return;
          received = true;
          this.update(report);
        },
        this.onInterrupted,
      );
      await this.socket.connect();
    } catch {
      if (current === this.generation) this.onInterrupted();
    }
  }

  private onClosed = (): void => this.update({ status: MaintenanceStatus.MAINTENANCE });

  private onInterrupted = (): void => {
    if (this.state.report.status !== MaintenanceStatus.AVAILABLE) this.update(this.state.report, true);
  };

  private update(report: IMaintenance, interrupted = false): void {
    if (!report || !Object.values(MaintenanceStatus).includes(report.status)) return;
    this.state = { report, interrupted };
    try {
      if (report.status === MaintenanceStatus.AVAILABLE)
        sessionStorage.removeItem(MaintenanceService.STORAGE_KEY);
      else
        sessionStorage.setItem(
          MaintenanceService.STORAGE_KEY,
          JSON.stringify({ ...this.state, savedAt: Date.now() }),
        );
    } catch {
      // Storage is optional in private browsing.
    }
    this.listeners.forEach((listener) => listener());
  }

  private restore(): IMaintenanceState {
    try {
      const saved = JSON.parse(sessionStorage.getItem(MaintenanceService.STORAGE_KEY) || 'null');
      if (
        saved &&
        Date.now() - saved.savedAt < 3600000 &&
        [MaintenanceStatus.SCHEDULED, MaintenanceStatus.MAINTENANCE].includes(saved.report?.status)
      )
        return { report: saved.report, interrupted: saved.interrupted === true };
    } catch {
      // Ignore unavailable storage and incomplete snapshots.
    }
    return { report: { status: MaintenanceStatus.AVAILABLE }, interrupted: false };
  }
}
export const maintenanceService = new MaintenanceService();
