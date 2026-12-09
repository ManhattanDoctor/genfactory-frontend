import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { request } from '../lib/api';

export function useSearchOptions<T>(session: string, path: string, input: string, lookup: boolean) {
  const [focused, setFocused] = useState(false);
  const [term, setTerm] = useState('');
  const query = input.trim();
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query), 500);
    return () => clearTimeout(timer);
  }, [query]);
  const suggesting = focused && !lookup && !!query && query !== '.' && query !== '..' && term === query;
  const matches = useQuery({
    queryKey: [path, session, term],
    queryFn: ({ signal }) => request<T[]>(`${path}/${encodeURIComponent(term)}`, { signal }, session),
    enabled: suggesting,
    retry: false,
  });
  const options = suggesting ? (matches.data ?? []) : [];
  const status =
    suggesting && matches.isError
      ? 'Подсказки недоступны.'
      : suggesting && matches.isSuccess && !options.length
        ? 'Совпадений нет.'
        : undefined;
  return { options, status, onFocusChange: setFocused };
}
