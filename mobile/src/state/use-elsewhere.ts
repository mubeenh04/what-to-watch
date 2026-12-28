import { useEffect, useRef, useState } from 'react';

import { searchEverywhere } from '../lib/api';
import type { ElsewhereTitle } from '../lib/elsewhere';
import { supabase } from '../lib/supabase';
import { useAppData } from './app-data';

/** Matches from every section. `matches` is null when nothing has been searched, or it failed. */
export type Elsewhere = { matches: ElsewhereTitle[] | null; loading: boolean; failed: boolean };

/** One letter matches far too much to be worth looking everywhere for. */
const MIN_LENGTH = 2;

/** Searches Home, Explore, Watchlist and History together, alongside the page's own search. */
export function useElsewhere(search: string): Elsewhere {
  const { filters, version } = useAppData();
  const key = search.length >= MIN_LENGTH ? JSON.stringify([search, filters]) : '';
  const [answer, setAnswer] = useState<{ key: string; matches: ElsewhereTitle[] | null }>({ key: '', matches: null });
  const request = useRef(0);

  // Moves (version) refetch quietly: the old matches stay up until the new ones arrive.
  useEffect(() => {
    const id = ++request.current;
    if (!key) return;
    searchEverywhere(supabase, search, filters)
      .catch((e) => {
        console.warn('Searching the other lists failed:', (e as Error)?.message);
        return null;
      })
      .then((matches) => {
        if (id === request.current) setAnswer({ key, matches });
      });
    // `key` stands for search and filters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version]);

  if (!key) return { matches: null, loading: false, failed: false };
  if (answer.key !== key) return { matches: null, loading: true, failed: false };
  return { matches: answer.matches, loading: false, failed: !answer.matches };
}
