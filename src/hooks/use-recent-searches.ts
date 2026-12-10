import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

const RECENT_SEARCHES_STORAGE_KEY = 'cafetch.recent-searches.v1';
const MAX_RECENT_SEARCHES = 6;

export function useRecentSearches() {
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(RECENT_SEARCHES_STORAGE_KEY)
      .then((stored) => {
        if (!active || !stored) return;
        const parsed: unknown = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.every((value) => typeof value === 'string')) {
          setRecentSearches(parsed.slice(0, MAX_RECENT_SEARCHES));
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const rememberSearch = useCallback((value: string) => {
    const search = value.trim();
    if (!search) return;

    setRecentSearches((current) => {
      const next = [search, ...current.filter((item) => item.toLowerCase() !== search.toLowerCase())].slice(
        0,
        MAX_RECENT_SEARCHES
      );
      void AsyncStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  return { recentSearches, rememberSearch };
}
