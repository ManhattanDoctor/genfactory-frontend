import { LoadingIndicator } from '../../components/LoadingIndicator';
import { storefrontOriginal } from '../../lib/storefrontImage';
import { useMemo, useState, type ComponentProps, type ReactElement } from 'react';
import { Download, RotateCcw, Trash2 } from 'lucide-react';
import imageGenerations from './image-generations.json';
import type { IModelDescription } from '../../lib/types';
import { findTemplateModel } from '../catalog/presentation';
import type { ITemplateCard } from '../content-studio/materials';
import { shuffle } from 'lodash';
import { FeedPreview } from '../content-studio/FeedPreview';
import { Masonry } from '../../components/Masonry';

export type FeedCard = (typeof imageGenerations)[number];
export const generationsByKind: Record<'image' | 'video', FeedCard[]> = {
  image: imageGenerations,
  video: [],
};
const tabs = [
  {
    key: 'templates',
    name: 'Шаблоны',
    icon: (
      <>
        <rect x="4" y="4" width="7" height="7" rx="1.5" />
        <rect x="13" y="4" width="7" height="7" rx="1.5" />
        <rect x="4" y="13" width="7" height="7" rx="1.5" />
        <rect x="13" y="13" width="7" height="7" rx="1.5" />
      </>
    ),
  },
  {
    key: 'generations',
    name: 'Генерации',
    icon: (
      <>
        <rect x="7" y="8" width="12" height="12" rx="2" />
        <path d="M5 16V6a2 2 0 0 1 2-2h10" />
        <circle cx="11" cy="12.5" r="1.2" />
        <path d="M8.5 17.5l2.4-2.8 1.8 1.6 2.8-3.3 2 2.5" />
      </>
    ),
  },
  { key: 'shuffle', name: 'Перемешать', icon: <path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5" /> },
] as const;
export type FeedTab = (typeof tabs)[number]['key'];
export function DesignFeed({
  kind,
  models,
  tab,
  onTab,
  archive,
  loadingTemplates,
  onApplyArchive,
  onApply,
  busy,
  children = [],
  layout,
}: {
  kind: 'image' | 'video';
  models: IModelDescription[];
  tab: FeedTab;
  onTab: (tab: FeedTab) => void;
  archive: ITemplateCard[];
  loadingTemplates: boolean;
  onApplyArchive: (card: ITemplateCard) => void;
  onApply: (card: FeedCard) => void;
  busy: boolean;
  children?: ReactElement[];
  layout?: Omit<ComponentProps<typeof Masonry>, 'children'>;
}) {
  const feed = generationsByKind[kind];
  const hints: Record<FeedTab, string> = {
    templates: kind === 'video' ? 'Выбрать шаблон ролика' : 'Выбрать шаблон изображения',
    generations: kind === 'video' ? 'Посмотреть свои видео' : 'Посмотреть свои изображения и примеры',
    shuffle: 'Перемешать шаблоны и примеры',
  };
  const [revision, setRevision] = useState(0);
  const [hidden, setHidden] = useState<string[]>([]);
  const templates = archive;
  const generations = useMemo(
    () => feed.filter((card) => findTemplateModel(models, card.modelId, card.modelTitle)),
    [feed, models],
  );
  const mixed = useMemo(
    () => shuffle([...templates, ...generations]).slice(0, 40),
    [templates, generations, revision],
  );
  const cards = tab === 'shuffle' ? mixed : tab === 'templates' ? templates : generations;
  const feedCards = cards
    .filter((c) => !hidden.includes(c.id))
    .map((card) => {
      const template = 'kind' in card;
      const apply = () => (template ? onApplyArchive(card) : onApply(card));
      const aspectRatio = template
        ? card.previewRatio || (kind === 'video' ? '16 / 9' : '1')
        : card.previewWidth && card.previewHeight
          ? `${card.previewWidth} / ${card.previewHeight}`
          : kind === 'video'
            ? '16 / 9'
            : '1';
      return (
        <article key={card.id} className="card" data-kind={template ? 'template' : 'gen'}>
          <FeedPreview
            item={{
              kind,
              src: card.src,
              poster: card.poster,
              previewSrc: template ? card.previewSrc : undefined,
            }}
            aspectRatio={aspectRatio}
            label={(template ? 'Использовать шаблон ' : 'Повторить ') + card.title}
            title={template ? card.title : card.modelTitle}
            action={template ? 'Использовать шаблон' : 'Создать похожее'}
            disabled={busy}
            onOpen={apply}
          />
          {!template && (
            <div className="card-actions">
              <a className="icon-btn" href={storefrontOriginal(card.src)} download aria-label="Скачать">
                <Download />
              </a>
              <button className="icon-btn" aria-label="Повторить" disabled={busy} onClick={apply}>
                <RotateCcw />
              </button>
              <button
                className="icon-btn"
                aria-label="Удалить из ленты"
                onClick={() => setHidden((ids) => [...ids, card.id])}
              >
                <Trash2 />
              </button>
            </div>
          )}
        </article>
      );
    });
  const content = [...children, ...feedCards];
  return (
    <div className="design-feed">
      <div className="feed-top">
        <div className="feed-tabs" role="tablist" aria-label="Что показать">
          {tabs.map(({ key, name, icon }) => (
            <button
              key={key}
              role="tab"
              className={'feed-tab' + (key === tab ? ' is-active' : '')}
              aria-label={name}
              aria-description={hints[key]}
              aria-selected={tab === key}
              onClick={() => {
                onTab(key);
                if (key === 'shuffle') setRevision((n) => n + 1);
              }}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                {icon}
              </svg>
            </button>
          ))}
        </div>
      </div>
      <div className={tab === 'generations' ? 'wall generation-wall' : 'wall'} role="tabpanel">
        {loadingTemplates && tab !== 'generations' && content.length === 0 && (
          <LoadingIndicator centered label="Загружаем шаблоны" />
        )}
        <Masonry {...layout} ordered={tab !== 'generations'}>
          {content}
        </Masonry>
      </div>
    </div>
  );
}
