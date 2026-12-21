import { MaintenanceStatus, type IMaintenance } from '../../.gnosis-client/api/config/IMaintenance';
import { api } from './api';

interface IMaintenanceState {
  report: IMaintenance;
  interrupted: boolean;
}

export class MaintenanceService {
  private static readonly STORAGE_KEY = 'genfactory.maintenance';
  private readonly listeners = new Set<() => void>();
  private state = this.restore();
  private timer?: number;
  private generation = 0;

  public getSnapshot = (): IMaintenanceState => this.state;

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      const current = ++this.generation;
      window.addEventListener('genfactory:maintenance', this.onClosed);
      void Promise.resolve().then(() => this.check(current));
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size) return;
      this.generation++;
      window.removeEventListener('genfactory:maintenance', this.onClosed);
      window.clearTimeout(this.timer);
    };
  };

  public isClosed(report: IMaintenance): boolean {
    return report.status === MaintenanceStatus.MAINTENANCE;
  }

  private onClosed = (): void => {
    if (this.isClosed(this.state.report)) return;
    this.update({ status: MaintenanceStatus.MAINTENANCE });
    this.retry(++this.generation);
  };

  private retry(current: number): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.check(current), 3000);
  }

  private async check(current: number): Promise<void> {
    if (current !== this.generation) return;
    try {
      const { maintenance } = await api.config();
      if (current !== this.generation) return;
      this.update({
        status:
          maintenance && this.isClosed(maintenance)
            ? MaintenanceStatus.MAINTENANCE
            : MaintenanceStatus.AVAILABLE,
      });
    } catch {
      if (current !== this.generation || !this.isClosed(this.state.report)) return;
      this.update(this.state.report, true);
    }
    if (this.isClosed(this.state.report)) this.retry(current);
  }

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
        saved.report?.status === MaintenanceStatus.MAINTENANCE
      )
        return { report: saved.report, interrupted: saved.interrupted === true };
    } catch {
      // Ignore unavailable storage and incomplete snapshots.
    }
    return { report: { status: MaintenanceStatus.AVAILABLE }, interrupted: false };
  }
}
export const maintenanceService = new MaintenanceService();
