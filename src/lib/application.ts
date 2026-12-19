import type { IApplicationContext, IApplicationSource } from '../../.gnosis-client/application';

export function generationContext(source?: IApplicationSource): IApplicationContext {
  const id = 'genfactory';
  if (typeof source?.id !== 'string' || !/^[1-9]\d{0,9}$/.test(source.id) || Number(source.id) > 2147483647)
    return { id };
  const { version } = source;
  return {
    id,
    source: {
      id: source.id,
      ...(version !== undefined && Number.isSafeInteger(version) && version > 0 ? { version } : {}),
    },
  };
}
