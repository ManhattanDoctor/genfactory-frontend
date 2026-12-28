import type { IApplicationContext } from '../../../.gnosis-client/application';
import { PromptTemplate } from './PromptTemplate';
import { prepareComposerTemplate, rebaseComposerTemplate, updateComposerField } from './templateComposer';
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

// A template used in the editor is already part of the text. Only attachments add instructions.
export async function restoreGenerationTemplates(
  application: IApplicationContext | undefined,
  kind: string,
  cards: ITemplateCard[],
) {
  const data = application?.data;
  if (application?.id !== 'genfactory' || !data || typeof data.originalPrompt !== 'string') return;
  const { templates, originalPrompt, values } = data;
  if (!Array.isArray(templates) || !templates.length || templates.length > cards.length) return;
  const available = new Map(cards.filter((item) => item.kind === kind).map((item) => [item.id, item]));
  const picked: ITemplateCard[] = [];
  for (const source of templates) {
    const card = available.get(source?.id);
    if (
      !card ||
      !Number.isSafeInteger(source.version) ||
      source.version <= 0 ||
      card.version !== source.version
    )
      return;
    picked.push(card);
    available.delete(card.id);
  }
  const inline = data.inline === true ? picked.shift() : undefined;
  if (!inline) return { originalPrompt, picked };
  const item = await loadTemplate(inline).catch(() => undefined);
  if (!item || item.id !== inline.id || item.kind !== kind || item.version !== inline.version) return;
  let editor = prepareComposerTemplate(item.prompt, (item.references?.min ?? 0) > 0, item.fields);
  if (values && typeof values === 'object' && !Array.isArray(values)) {
    const variables = new PromptTemplate(item.prompt).variables;
    for (const [key, value] of Object.entries(values))
      if (variables.includes(key) && typeof value === 'string')
        editor = updateComposerField(editor, key, value);
  }
  return {
    originalPrompt,
    picked,
    inline,
    editor: { ...rebaseComposerTemplate(editor, originalPrompt), id: inline.id, version: inline.version },
  };
}
