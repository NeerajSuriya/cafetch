import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { PropsWithChildren } from 'react';

import { api, type CafeBranch } from '@/api/client';
import { orderRecommendedCafes, shuffleCafes } from '@/features/discover/recommended-order';
import { useCafeLocation } from '@/hooks/use-cafe-location';

const CATALOGUE_STORAGE_KEY = 'cafetch.catalogue.v1';

type CatalogueCache = {
  savedAt: number;
  cafes: CafeBranch[];
};

type CatalogueContextValue = {
  cafes: CafeBranch[];
  isLoading: boolean;
  isRefreshing: boolean;
  hasError: boolean;
  isStale: boolean;
  lastUpdated: number | null;
  refresh: () => Promise<void>;
};

const CatalogueContext = createContext<CatalogueContextValue | null>(null);

export function CatalogueProvider({ children }: PropsWithChildren) {
  const { location, state: locationState } = useCafeLocation();
  const locationRef = useRef(location);
  const [cafes, setCafes] = useState<CafeBranch[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [isStale, setIsStale] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const requestRef = useRef<Promise<void> | null>(null);
  const hasCatalogueRef = useRef(false);
  const mountedRef = useRef(true);

  const refresh = useCallback(async () => {
    if (requestRef.current) return requestRef.current;

    const request = (async () => {
      if (mountedRef.current) {
        setIsRefreshing(true);
        setHasError(false);
      }

      try {
        const nextCafes = orderRecommendedCafes(
          await api.listAllCafes({ city: 'Chennai' }),
          locationRef.current
        );
        const savedAt = Date.now();

        if (!mountedRef.current) return;
        hasCatalogueRef.current = true;
        setCafes(nextCafes);
        setLastUpdated(savedAt);
        setIsStale(false);
        setHasError(false);
        try {
          await AsyncStorage.setItem(
            CATALOGUE_STORAGE_KEY,
            JSON.stringify({ savedAt, cafes: nextCafes } satisfies CatalogueCache)
          );
        } catch {
          // The in-memory catalogue remains usable when device storage is unavailable.
        }
      } catch {
        if (mountedRef.current) {
          setHasError(true);
          setIsStale(hasCatalogueRef.current);
        }
      } finally {
        if (mountedRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
        requestRef.current = null;
      }
    })();

    requestRef.current = request;
    return request;
  }, []);

  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  useEffect(() => {
    if (!hasCatalogueRef.current) return;

    if (location) {
      setCafes((current) => orderRecommendedCafes(current, location));
    } else if (locationState === 'denied' || locationState === 'unavailable' || locationState === 'error') {
      setCafes((current) => shuffleCafes(current));
    }
  }, [location, locationState]);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;

    const hydrate = async () => {
      try {
        const stored = await AsyncStorage.getItem(CATALOGUE_STORAGE_KEY);
        if (stored && active) {
          const parsed: unknown = JSON.parse(stored);
          if (
            parsed &&
            typeof parsed === 'object' &&
            'savedAt' in parsed &&
            typeof parsed.savedAt === 'number' &&
            'cafes' in parsed &&
            Array.isArray(parsed.cafes)
          ) {
              hasCatalogueRef.current = true;
            setCafes(orderRecommendedCafes(parsed.cafes as CafeBranch[], locationRef.current));
            setLastUpdated(parsed.savedAt);
            setIsStale(true);
            setIsLoading(false);
          }
        }
      } catch {
        // A corrupt or unavailable cache should not block the network refresh.
      }

      if (active) void refresh();
    };

    void hydrate();

    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, [refresh]);

  const value = useMemo(
    () => ({ cafes, isLoading, isRefreshing, hasError, isStale, lastUpdated, refresh }),
    [cafes, hasError, isLoading, isRefreshing, isStale, lastUpdated, refresh]
  );

  return <CatalogueContext.Provider value={value}>{children}</CatalogueContext.Provider>;
}

export function useCatalogue() {
  const context = useContext(CatalogueContext);
  if (!context) throw new Error('useCatalogue must be used inside CatalogueProvider');
  return context;
}
