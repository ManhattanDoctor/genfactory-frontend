import type { ILogger } from '@ts-core/common';

export const realtimeLogger: ILogger = {
  log: () => {},
  warn: (message) =>
    console.warn(
      '[Realtime]',
      String(message?.message || message).replace(/Bearer\s+\S+/gi, 'Bearer [redacted]'),
    ),
  error: (message) =>
    console.error(
      '[Realtime]',
      String(message?.message || message).replace(/Bearer\s+\S+/gi, 'Bearer [redacted]'),
    ),
  debug: () => {},
  verbose: () => {},
};
