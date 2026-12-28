import type { IApplicationContext, IApplicationSource } from '../../.gnosis-client/application';

function templateSource(source?: IApplicationSource): IApplicationSource | undefined {
  if (typeof source?.id !== 'string' || !/^[1-9]\d{0,9}$/.test(source.id) || Number(source.id) > 2147483647)
    return;
  const { version } = source;
  return {
    id: source.id,
    ...(version !== undefined && Number.isSafeInteger(version) && version > 0 ? { version } : {}),
  };
}

export function generationContext(
  source?: IApplicationSource,
  repeat?: { originalPrompt: string; picked?: IApplicationSource[]; values?: Record<string, string> },
): IApplicationContext {
  const application: IApplicationContext = { id: 'genfactory' };
  const sources = [...(source?.id ? [source] : []), ...(repeat?.picked ?? [])];
  const templates = sources.map(templateSource);
  if (!templates.length || templates.some((item) => !item)) return application;
  if (templates.length === 1) application.source = templates[0];
  if (repeat) {
    application.data = {
      originalPrompt: repeat.originalPrompt,
      templates,
      ...(source?.id && { inline: true }),
      ...(repeat.values && Object.keys(repeat.values).length && { values: repeat.values }),
    };
  }
  return application;
}
