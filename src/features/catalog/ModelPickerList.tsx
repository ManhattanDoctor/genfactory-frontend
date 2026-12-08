import { CloseButton } from '../../components/Modal';
import { PickerOptionLabel } from './PickerOptionLabel';
import { LazyImage } from '../../components/LazyImage';
import { MODEL_SEARCH_MIN_COUNT } from './presentation';
import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { Box, Check, Heart, Info } from 'lucide-react';
import './model-picker-list.css';

const marks: [RegExp, string][] = [
  [/gemini|veo|nano[- ]banana/i, 'google-gemini'],
  [/google|imagen/i, 'google'],
  [/openai|gpt|sora/i, 'openai'],
  [/grok|x-ai|\bxai\b/i, 'xai-grok'],
  [/runway|\bgen[- ]?[34]\b/i, 'runway'],
  [/bytedance|seedance|seedream/i, 'bytedance'],
  [/alibaba|qwen|\bwan/i, 'alibaba'],
  [/flux|black[- ]forest/i, 'black-forest-labs-flux'],
  [/microsoft|mai-image/i, 'microsoft'],
  [/kling|kuaishou/i, 'kuaishou'],
  [/luma|dream machine/i, 'luma'],
  [/recraft/i, 'recraft'],
  [/minimax|hailuo/i, 'minimax'],
  [/meta-llama|\bllama|movie gen/i, 'meta'],
  [/anthropic|claude/i, 'anthropic'],
  [/moonshot|kimi/i, 'moonshot'],
  [/huggingface/i, 'huggingface'],
];

type Item = { id: string; title: string; summary?: string; tags?: string[] };

function favoriteScrollAnchor(button: HTMLButtonElement) {
  const row = button.closest<HTMLElement>('.gf-model-row');
  if (!row?.parentElement) return;
  let scroll: HTMLElement | null = row.parentElement;
  while (
    scroll &&
    !(scroll.scrollHeight > scroll.clientHeight && /^(auto|scroll)$/.test(getComputedStyle(scroll).overflowY))
  ) {
    scroll = scroll.parentElement;
  }
  if (!scroll) return;
  const viewport = scroll.getBoundingClientRect();
  const top = row.getBoundingClientRect().top;
  let nearest: HTMLElement | undefined;
  let distance = Infinity;
  for (const other of row.parentElement.querySelectorAll<HTMLElement>('.gf-model-row')) {
    if (other === row) continue;
    const rect = other.getBoundingClientRect();
    const delta = Math.abs(rect.top - top);
    if (rect.bottom > viewport.top && rect.top < viewport.bottom && delta < distance) {
      nearest = other;
      distance = delta;
    }
  }
  if (nearest) return { scroll, row: nearest, offset: nearest.getBoundingClientRect().top - viewport.top };
}

export function ModelPickerList({
  items,
  selected,
  favorites,
  onSelect,
  onFavorite,
  onInfo,
  onClose,
  showSearch = true,
  groupFavorites = true,
}: {
  items: Item[];
  selected?: string;
  favorites?: string[];
  onSelect: (id: string) => void;
  onFavorite?: (id: string) => void;
  onInfo?: (id: string) => void;
  onClose?: () => void;
  showSearch?: boolean;
  groupFavorites?: boolean;
}) {
  const anchor = useRef<ReturnType<typeof favoriteScrollAnchor>>(undefined);
  useLayoutEffect(() => {
    const saved = anchor.current;
    anchor.current = undefined;
    if (saved?.row.isConnected) {
      saved.scroll.scrollTop +=
        saved.row.getBoundingClientRect().top - saved.scroll.getBoundingClientRect().top - saved.offset;
    }
  });
  const [search, setSearch] = useState('');
  const searchable = showSearch && items.length >= MODEL_SEARCH_MIN_COUNT;
  const query = searchable ? search.trim().toLowerCase() : '';
  const matches = items.filter(({ id, title, summary, tags }) =>
    [title, id, summary, ...(tags || [])].join(' ').toLowerCase().includes(query),
  );
  const firstFavorite = matches.find((item) => favorites?.includes(item.id))?.id;
  const firstOther = matches.find((item) => !favorites?.includes(item.id))?.id;
  return (
    <div className={onClose ? 'gf-model-list composer-model-list' : 'gf-model-list'}>
      {searchable && (
        <div className="image-model-head">
          <input
            type="search"
            className="gf-model-search"
            aria-label="Поиск моделей"
            placeholder={onClose ? 'Найти модель' : 'Поиск моделей'}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {onClose && <CloseButton onClose={onClose} />}
        </div>
      )}
      <div className={onClose ? 'gf-model-results panel-scroll' : 'gf-model-results'}>
        {matches.map(({ id, title, summary, tags }) => {
          // The part before ":" identifies the adapter, which can serve multiple brands.
          const model = id.slice(id.indexOf(':') + 1);
          const mark = marks.find(([pattern]) => pattern.test(model + ' ' + title))?.[1];
          const favorite = favorites?.includes(id);
          return (
            <Fragment key={id}>
              {onClose && groupFavorites && firstFavorite && (id === firstFavorite || id === firstOther) && (
                <div className="model-group-label">{id === firstFavorite ? 'Избранное' : 'Все модели'}</div>
              )}
              <div className="gf-model-row">
                <button
                  type="button"
                  role="option"
                  aria-selected={selected === id}
                  aria-label={title}
                  className="gf-model-choice"
                  onClick={() => onSelect(id)}
                >
                  {mark ? (
                    <LazyImage src={'/media/model-logos/' + mark + '.svg'} width="26" height="26" alt="" />
                  ) : (
                    <span aria-hidden="true" className="gf-model-placeholder">
                      <Box size={18} />
                    </span>
                  )}
                  <PickerOptionLabel title={title} summary={summary}>
                    <span className="gf-model-tags">
                      {' '}
                      {(tags ?? (/\b(fast|turbo|highspeed)\b/i.test(model) ? ['Быстро'] : [])).map((tag) => (
                        <span key={tag} className="compact-tag">
                          {tag}
                        </span>
                      ))}
                    </span>
                  </PickerOptionLabel>
                  {!onClose && (
                    <span aria-hidden="true" className="gf-model-check">
                      {selected === id && <Check size={12} />}
                    </span>
                  )}
                </button>
                <div className="gf-model-actions">
                  {onClose && selected === id && (
                    <span aria-hidden="true" className="gf-model-check">
                      <Check size={18} strokeWidth={2.5} />
                    </span>
                  )}
                  {onFavorite && (
                    <button
                      type="button"
                      aria-pressed={favorite}
                      aria-label={(favorite ? 'Убрать из избранных: ' : 'В избранные: ') + title}
                      onClick={(event) => {
                        anchor.current = favoriteScrollAnchor(event.currentTarget);
                        onFavorite(id);
                      }}
                    >
                      <Heart size={onClose ? 18 : 16} fill={favorite ? 'currentColor' : 'none'} />
                    </button>
                  )}
                  {onInfo && (
                    <button
                      type="button"
                      aria-label={'О модели ' + title}
                      onClick={(event) => {
                        event.currentTarget.focus({ preventScroll: true });
                        onInfo(id);
                      }}
                    >
                      {onClose ? 'i' : <Info size={16} />}
                    </button>
                  )}
                </div>
              </div>
            </Fragment>
          );
        })}
        {!matches.length && <p role="status">Модели не найдены.</p>}
      </div>
    </div>
  );
}
