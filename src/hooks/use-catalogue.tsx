import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PropsWithChildren } from 'react';

import { api, clearApiCache, type CafeBranch, type ListCafesParameters, type ListCafesResponse } from '@/api/client';

export const CATALOGUE_PAGE_SIZE = 30;

type CatalogueOptions = Omit<ListCafesParameters, 'pageSize'> & {
  page?: number;
  pageSize?: number;
  loadAll?: boolean;
  enabled?: boolean;
};

type CatalogueState = {
  cafes: CafeBranch[];
  pagination: ListCafesResponse['pagination'];
  isLoading: boolean;
  isRefreshing: boolean;
  hasError: boolean;
  isStale: boolean;
  lastUpdated: number | null;
  refresh: () => Promise<void>;
};

const emptyPagination: ListCafesResponse['pagination'] = {
  page: 1,
  pageSize: CATALOGUE_PAGE_SIZE,
  total: '0',
  totalPages: '0',
  hasPrevious: false,
  hasNext: false,
};

export function CatalogueProvider({ children }: PropsWithChildren) {
  return children;
}

export function useCatalogue(options: CatalogueOptions = {}): CatalogueState {
  const {
    area,
    city,
    latitude,
    longitude,
    maxDistanceKm,
    maxPriceLevel,
    minRating,
    openNow,
    page: requestedPage,
    pageSize: requestedPageSize,
    parking,
    priceLevel,
    q,
    sortBy,
    tags,
    ids,
    minLatitude,
    maxLatitude,
    minLongitude,
    maxLongitude,
    loadAll: requestedLoadAll,
    enabled: requestedEnabled,
  } = options;
  const page = requestedPage ?? 1;
  const loadAll = requestedLoadAll ?? false;
  const enabled = requestedEnabled ?? true;
  const parameters = useMemo(
    () => ({ area, city, latitude, longitude, maxDistanceKm, maxPriceLevel, minRating, openNow, page, pageSize: requestedPageSize ?? CATALOGUE_PAGE_SIZE, parking, priceLevel, q, sortBy, tags, ids, minLatitude, maxLatitude, minLongitude, maxLongitude }),
    [area, city, latitude, longitude, maxDistanceKm, maxPriceLevel, minRating, openNow, page, parking, priceLevel, q, requestedPageSize, sortBy, tags, ids, minLatitude, maxLatitude, minLongitude, maxLongitude]
  );
  const queryKey = JSON.stringify({ enabled, loadAll, parameters });

  const fetchCatalogue = useCallback(async () => {
    if (!enabled) {
      return { data: [], pagination: emptyPagination } satisfies ListCafesResponse;
    }
    if (!loadAll) return api.listCafes(parameters);
    const { page: _page, pageSize: _pageSize, ...allParameters } = parameters;
    const data = await api.listAllCafes(allParameters);
    return {
      data,
      pagination: {
        page: 1,
        pageSize: data.length,
        total: String(data.length),
        totalPages: data.length > 0 ? '1' : '0',
        hasPrevious: false,
        hasNext: false,
      },
    } satisfies ListCafesResponse;
  }, [enabled, loadAll, parameters]);
  const [cafes, setCafes] = useState<CafeBranch[]>([]);
  const [pagination, setPagination] = useState(emptyPagination);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);

  const load = useCallback(async (refresh = false) => {
    if (refresh) {
      clearApiCache();
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setHasError(false);

    try {
      const response = await fetchCatalogue();
      setCafes(response.data);
      setPagination(response.pagination);
      setLastUpdated(Date.now());
    } catch {
      setHasError(true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [fetchCatalogue]);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setHasError(false);

    void fetchCatalogue()
      .then((response) => {
        if (!active) return;
        setCafes(response.data);
        setPagination(response.pagination);
        setLastUpdated(Date.now());
      })
      .catch(() => {
        if (active) setHasError(true);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchCatalogue, queryKey]);

  return {
    cafes,
    pagination,
    isLoading,
    isRefreshing,
    hasError,
    isStale: false,
    lastUpdated,
    refresh: () => load(true),
  };
}
