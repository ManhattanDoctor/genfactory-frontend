import { LoadingIndicator } from '../../components/LoadingIndicator';
import { memo, useMemo, type ReactElement } from 'react';
import { Heart } from 'lucide-react';
import type { ITemplateCard } from './materials';
import { Masonry } from '../../components/Masonry';
import { TemplateMedia } from './TemplateMedia';
interface Props {
  tag: string;
  setTag: (value: string) => void;
  favoritesOnly: boolean;
  setFavoritesOnly: (value: boolean) => void;
  favorites: string[];
  toggleFavorite: (id: string) => void;
  tags: string[];
  visible: ITemplateCard[];
  loading: boolean;
  busy: boolean;
  pick: (item: ITemplateCard) => Promise<void>;
}
export const StudioTemplateGallery = memo(function StudioTemplateGallery({
  tag,
  setTag,
  favoritesOnly,
  setFavoritesOnly,
  favorites,
  toggleFavorite,
  tags,
  visible,
  loading,
  busy,
  pick,
}: Props): ReactElement {
  const ratios = useMemo(
    () =>
      new Map(
        visible.map((item) => {
          const [width, height] = (item.previewRatio || '1 / 1').split(/[:/]/).map(Number);
          return [item.id, width > 0 && height > 0 ? height / width : 1];
        }),
      ),
    [visible],
  );
  return (
    <div className="cw-templates-pane">
      <div className="cw-genres" role="group" aria-label="Теги">
        <button
          type="button"
          className={`cw-genre ${!tag && !favoritesOnly ? 'is-on' : ''}`}
          onClick={() => {
            setTag('');
            setFavoritesOnly(false);
          }}
        >
          Все
        </button>
        <button
          type="button"
          className={`cw-genre ${favoritesOnly ? 'is-on' : ''}`}
          aria-label="Избранные шаблоны"
          aria-pressed={favoritesOnly}
          onClick={() => {
            setTag('');
            setFavoritesOnly(true);
          }}
        >
          Избранное
        </button>
        {tags.map((g) => (
          <button
            key={g}
            type="button"
            className={`cw-genre ${tag === g ? 'is-on' : ''}`}
            onClick={() => {
              setFavoritesOnly(false);
              setTag(g);
            }}
          >
            {g}
          </button>
        ))}
      </div>
      <div className="cw-scroll" id="cw-gallery">
        {!!visible.length && (
          <Masonry ordered estimateHeight={(key, width) => width * (ratios.get(key) ?? 1) + 30}>
            {visible.map((item) => (
              <article
                className="cw-card ds-template-card"
                data-kind={item.kind === 'presentation' ? 'slides' : item.kind}
                key={item.id}
              >
                <div
                  className="cw-card-media ds-template-media"
                  style={{ aspectRatio: item.previewRatio || '1 / 1' }}
                >
                  <TemplateMedia item={item} />
                  <span className="studio-template-badge">
                    {item.references?.min ? 'Нужно фото' : item.kind === 'video' ? 'Видео' : 'Изображение'}
                  </span>
                  <button
                    type="button"
                    className="cw-template-open"
                    aria-label={`Открыть шаблон: ${item.title}`}
                    disabled={busy}
                    onClick={(event) => {
                      event.currentTarget.focus({ preventScroll: true });
                      void pick(item);
                    }}
                  />
                  <button
                    type="button"
                    className={`cw-fav ${favorites.includes(item.id) ? 'is-on' : ''}`}
                    aria-label={`В избранное: ${item.title}`}
                    aria-pressed={favorites.includes(item.id)}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavorite(item.id);
                    }}
                  >
                    <Heart size={18} fill={favorites.includes(item.id) ? 'currentColor' : 'none'} />
                  </button>
                </div>
                <button disabled={busy} className="studio-template-caption" onClick={() => void pick(item)}>
                  {item.title}
                </button>
              </article>
            ))}
          </Masonry>
        )}
        {loading && <LoadingIndicator centered label="Загружаем шаблоны" />}
        {!loading && !visible.length && (
          <p className="cw-gallery-empty">
            {favoritesOnly ? 'В избранном пока ничего нет.' : 'Таких шаблонов нет.'}
          </p>
        )}
      </div>
    </div>
  );
});
