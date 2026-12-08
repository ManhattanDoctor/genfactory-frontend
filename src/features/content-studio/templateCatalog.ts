import { publishedTemplate } from './publishedTemplates';
import type { ITemplate, ITemplateCard } from './materials';
import savedIds from './savedTemplateIds.json';

const previousIds: Readonly<Record<string, string>> = savedIds;

export function templateTagKey(tag: string): string {
  return tag.trim().normalize('NFC').toLowerCase();
}

export function templateTags(cards: ITemplateCard[]): string[] {
  return Array.from(
    new Map(
      cards.flatMap((card) => (card.tags ?? []).map((tag) => [templateTagKey(tag), tag] as const)),
    ).values(),
  );
}

/** Convert IDs only when reading favorites or projects saved before the catalog migration. */
export function savedTemplateId(id: string): string {
  return Object.hasOwn(previousIds, id) ? previousIds[id] : id;
}

export async function loadTemplate(card: ITemplateCard): Promise<ITemplate> {
  if (card.kind !== 'image' && card.kind !== 'video') throw new Error('Неизвестный тип шаблона.');
  if (!/^[1-9]\d*$/.test(card.id)) throw new Error('Не удалось загрузить текст шаблона.');
  return publishedTemplate(card.id);
}
