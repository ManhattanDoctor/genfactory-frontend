import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { UserRound } from 'lucide-react';
import type { User } from '../../.gnosis-client/user';
import { request } from '../lib/api';
import './user-search.css';
type Match = User;
function RecipientAvatar({ src }: { src?: string }) {
  const [failed, setFailed] = useState(false);
  return src && !failed ? (
    <img
      src={src}
      width={24}
      height={24}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  ) : (
    <UserRound size={24} aria-hidden="true" />
  );
}

export function UserSearch({
  id,
  session,
  input,
  lookup,
  pending,
  onChange,
  onChoose,
}: {
  id: string;
  session: string;
  input: string;
  lookup: boolean;
  pending: boolean;
  onChange: (input: string) => void;
  onChoose: (match: Match) => void;
}) {
  const [focused, setFocused] = useState(false);
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const prefix = id === 'credit-user' ? 'credit' : id;
  const query = input.trim();
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query), 500);
    return () => clearTimeout(timer);
  }, [query]);
  const suggesting = focused && !lookup && !!query && query !== '.' && query !== '..' && term === query;
  const matches = useQuery({
    queryKey: ['user-search', session, term],
    queryFn: ({ signal }) => request<Match[]>(`/userSearch/${encodeURIComponent(term)}`, { signal }, session),
    enabled: suggesting,
    retry: false,
  });
  const options = suggesting ? (matches.data ?? []) : [];
  const activeId = options[active]?.id;
  useEffect(() => {
    if (activeId !== undefined)
      document.getElementById(prefix + '-match-' + activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId, prefix]);
  function choose(match: Match) {
    setFocused(false);
    setActive(0);
    onChoose(match);
  }
  return (
    <>
      {' '}
      <div className="credit-search">
        <input
          id={id}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={options.length > 0}
          aria-controls={prefix + '-matches'}
          aria-activedescendant={options[active] ? prefix + '-match-' + options[active].id : undefined}
          placeholder="Имя, email, телефон или ID"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setFocused(false);
              setActive(0);
            } else if (options.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
              event.preventDefault();
              setActive(
                event.key === 'ArrowDown'
                  ? (active + 1) % options.length
                  : (active <= 0 ? options.length : active) - 1,
              );
            } else if (event.key === 'Enter' && options[active]) {
              event.preventDefault();
              const match = options[active];
              choose(match);
            }
          }}
          value={input}
          maxLength={254}
          autoComplete="off"
          disabled={pending}
          onChange={(e) => {
            onChange(e.target.value);
            setActive(0);
            setFocused(true);
          }}
        />
        <div
          id={prefix + '-matches'}
          role="listbox"
          aria-label="Найденные пользователи"
          hidden={!options.length}
        >
          {options.map((match, index) => (
            <button
              key={match.id}
              id={prefix + '-match-' + match.id}
              role="option"
              aria-selected={index === active}
              type="button"
              tabIndex={-1}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(match)}
            >
              <RecipientAvatar key={match.preferences?.picture} src={match.preferences?.picture} />
              <span>
                {match.preferences?.name || match.login || match.preferences?.email || 'Пользователь'}
              </span>
              <small>ID {match.id}</small>
            </button>
          ))}
        </div>
      </div>
      {suggesting && matches.isSuccess && !options.length && <small role="status">Совпадений нет.</small>}
      {suggesting && matches.isError && <small role="status">Подсказки недоступны.</small>}
    </>
  );
}
