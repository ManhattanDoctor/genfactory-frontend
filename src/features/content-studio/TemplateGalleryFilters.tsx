import { Heart } from 'lucide-react';

export function TemplateGalleryFilters({
  tag,
  setTag,
  favoritesOnly,
  setFavoritesOnly,
  tags,
}: {
  tag: string;
  setTag: (value: string) => void;
  favoritesOnly: boolean;
  setFavoritesOnly: (value: boolean) => void;
  tags: string[];
}) {
  const all = !tag && !favoritesOnly;
  return (
    <div className="cw-genres" role="group" aria-label="Теги">
      <button
        type="button"
        className={`cw-genre ${all ? 'is-on' : ''}`}
        aria-pressed={all}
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
      {tags.map((name) => (
        <button
          key={name}
          type="button"
          className={`cw-genre ${tag === name ? 'is-on' : ''}`}
          aria-pressed={tag === name}
          onClick={() => {
            setFavoritesOnly(false);
            setTag(name);
          }}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

export function TemplateFavoriteButton({
  title,
  favorite,
  onToggle,
}: {
  title: string;
  favorite: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={`cw-fav ${favorite ? 'is-on' : ''}`}
      aria-label={`В избранное: ${title}`}
      aria-pressed={favorite}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
    >
      <Heart size={18} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" />
    </button>
  );
}
