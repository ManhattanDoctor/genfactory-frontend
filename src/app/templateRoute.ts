export const templateListPath = '/admin/templates';

export function templateIdFromPath(path: string): string | undefined {
  return /^\/admin\/templates\/([1-9]\d*)\/?$/i.exec(path)?.[1];
}
