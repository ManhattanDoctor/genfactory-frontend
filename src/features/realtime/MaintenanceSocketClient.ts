import '../../lib/transport-polyfills';
import { SocketClient } from '@ts-core/socket-client';
import type { Socket } from 'socket.io-client';
import {
  MAINTENANCE_EVENT,
  MAINTENANCE_NAMESPACE,
  type IMaintenance,
} from '../../../.gnosis-client/api/config/IMaintenance';
import { realtimeLogger } from './realtimeLogger';

export class MaintenanceSocketClient extends SocketClient {
  public constructor(
    url: string,
    private readonly receive: (report: IMaintenance) => void,
    private readonly interrupted: () => void,
  ) {
    super(realtimeLogger, {
      url,
      namespace: MAINTENANCE_NAMESPACE,
      path: '/socket.io',
      transports: ['websocket'],
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
    });
  }

  protected eventListenersAdd(socket: Socket): void {
    socket.on(MAINTENANCE_EVENT, this.receive);
    socket.on('disconnect', this.interrupted);
    socket.on('connect_error', this.interrupted);
  }

  protected eventListenersRemove(socket: Socket): void {
    socket.off(MAINTENANCE_EVENT, this.receive);
    socket.off('disconnect', this.interrupted);
    socket.off('connect_error', this.interrupted);
  }
}
