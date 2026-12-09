import { useState, useEffect, type ReactNode } from 'react';
import './user-search.css';

export interface SearchFieldProps<T> {
  id: string;
  input: string;
  pending: boolean;
  onChange: (input: string) => void;
  onChoose: (match: T) => void;
}

export function SearchControl<T extends { id: number }>({
  id,
  input,
  pending,
  onChange,
  onChoose,
  placeholder,
  listLabel,
  options,
  label,
  icon,
  status,
  onFocusChange,
}: SearchFieldProps<T> & {
  placeholder: string;
  listLabel: string;
  options: T[];
  label: (match: T) => string;
  icon?: (match: T) => ReactNode;
  status?: string;
  onFocusChange?: (focused: boolean) => void;
}) {
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const prefix = id === 'credit-user' ? 'credit' : id;
  const open = focused && !pending && options.length > 0;
  const activeId = open ? options[active]?.id : undefined;
  useEffect(() => {
    if (activeId !== undefined)
      document.getElementById(prefix + '-match-' + activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId, prefix]);
  function focus(value: boolean) {
    setFocused(value);
    onFocusChange?.(value);
    if (!value) setActive(0);
  }
  function choose(match: T) {
    focus(false);
    onChoose(match);
  }
  return (
    <div className="credit-search">
      <input
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={prefix + '-matches'}
        aria-activedescendant={activeId === undefined ? undefined : prefix + '-match-' + activeId}
        placeholder={placeholder}
        value={input}
        disabled={pending}
        autoComplete="off"
        maxLength={254}
        onFocus={() => focus(true)}
        onBlur={() => focus(false)}
        onChange={(event) => {
          setActive(0);
          focus(true);
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') focus(false);
          else if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            setActive((active + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
          } else if (event.key === 'Enter' && open && options[active]) {
            event.preventDefault();
            choose(options[active]);
          }
        }}
      />
      <div id={prefix + '-matches'} role="listbox" aria-label={listLabel} hidden={!open}>
        {open &&
          options.map((match, index) => (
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
              {icon?.(match)}
              <span>{label(match)}</span>
              <small>ID {match.id}</small>
            </button>
          ))}
      </div>
      {focused && status && <small role="status">{status}</small>}
    </div>
  );
}
