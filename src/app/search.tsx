import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { ComponentProps } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { CafeCard } from '@/components/cafe-card';
import { CafeFilterSheet } from '@/components/cafe-filter-sheet';
import { CafePagination } from '@/components/cafe-pagination';
import { CafeSearchBar } from '@/components/cafe-search-bar';
import { ThemedText } from '@/components/themed-text';
import { ScreenContainer } from '@/components/ui/screen-container';
import {
  countActiveDiscoverFilters,
  getSearchSuggestions,
  paginateDiscoverCafes,
  toDiscoverCafe,
} from '@/features/discover/cafe-view-model';
import { applyCatalogueCuration } from '@/features/curation/catalogue-curation';
import { useCafeLocation } from '@/hooks/use-cafe-location';
import { CATALOGUE_PAGE_SIZE, useCatalogue } from '@/hooks/use-catalogue';
import { useCafeFilters } from '@/hooks/use-cafe-filters';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useRecentSearches } from '@/hooks/use-recent-searches';
import { useTheme } from '@/hooks/use-theme';
import { getActiveCafeFilterLabels, getSortLabel } from '@/utils/cafe-filters';

const emptySearchIcon = {
  ios: 'magnifyingglass',
  android: 'search',
  web: 'search',
} as const satisfies ComponentProps<typeof SymbolView>['name'];

export default function SearchScreen() {
  const { area: areaParam } = useLocalSearchParams<{ area?: string | string[] }>();
  const selectedArea = Array.isArray(areaParam) ? areaParam[0] : areaParam;
  const theme = useTheme();
  const { filters, setFilters } = useCafeFilters();
  const { location, state: locationState, requestLocation } = useCafeLocation();
  const { recentSearches, rememberSearch } = useRecentSearches();
  const listRef = useRef<FlatList<ReturnType<typeof toDiscoverCafe>>>(null);
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [query, setQuery] = useState(selectedArea ?? '');
  const [page, setPage] = useState(1);
  const debouncedQuery = useDebouncedValue(query);
  const tagFilter = filters.aestheticTags.join(',');
  const hasLocation = location !== null;
  const { cafes, isLoading, isRefreshing, hasError, refresh } = useCatalogue({
    city: 'Chennai',
    area: selectedArea,
    q: debouncedQuery.trim() || undefined,
    loadAll: true,
    minRating: filters.minRating ?? undefined,
    maxPriceLevel: filters.maxPriceLevel ?? undefined,
    maxDistanceKm: hasLocation ? filters.maxDistanceKm ?? undefined : undefined,
    tags: tagFilter || undefined,
    parking: filters.parkingOnly ? true : undefined,
    openNow: filters.openNow ? true : undefined,
    latitude: location?.latitude,
    longitude: location?.longitude,
    sortBy: hasLocation || filters.sortBy !== 'nearest' ? filters.sortBy : 'recommended',
  });
  const discoverCafes = useMemo(
    () => applyCatalogueCuration(cafes).map(toDiscoverCafe),
    [cafes]
  );
  const activeFilterCount = countActiveDiscoverFilters(filters);
  const { data: results, pagination } = useMemo(
    () => paginateDiscoverCafes(discoverCafes, page, CATALOGUE_PAGE_SIZE),
    [discoverCafes, page]
  );
  const suggestions = useMemo(
    () => getSearchSuggestions(discoverCafes, query, recentSearches),
    [discoverCafes, query, recentSearches]
  );
  const activeLabels = getActiveCafeFilterLabels(filters);
  const normalizedQuery = debouncedQuery.trim().toLowerCase();

  useEffect(() => {
    setPage(1);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [debouncedQuery, selectedArea, filters.minRating, filters.maxPriceLevel, filters.maxDistanceKm, tagFilter, filters.parkingOnly, filters.openNow, filters.sortBy, location?.latitude, location?.longitude]);

  useEffect(() => {
    if (selectedArea !== undefined) setQuery(selectedArea);
  }, [selectedArea]);

  const submitSearch = () => {
    const submitted = query.trim();
    setQuery(submitted);
    if (submitted) rememberSearch(submitted);
  };

  const header = (
    <>
      <ThemedText type="small" themeColor="accent" style={styles.eyebrow}>
        DISCOVER  /  SEARCH
      </ThemedText>
      <ThemedText type="title" style={styles.heading}>
        Find your coffee spot.
      </ThemedText>
      <CafeSearchBar
        mode="input"
        value={query}
        onChangeText={setQuery}
        onSubmit={submitSearch}
        onClear={() => setQuery('')}
      />

      {suggestions.length > 0 && query.trim().length < 3 ? (
        <View style={styles.suggestions}>
          <ThemedText type="small" themeColor="textSecondary">
            {recentSearches.length > 0 && !query.trim() ? 'Recent searches' : 'Suggestions'}
          </ThemedText>
          <View style={styles.suggestionList}>
            {suggestions.map((suggestion) => (
              <Pressable
                key={suggestion}
                accessibilityRole="button"
                onPress={() => {
                  setQuery(suggestion);
                  rememberSearch(suggestion);
                }}
                style={[styles.suggestion, { borderColor: theme.border, backgroundColor: theme.surface }]}>
                <ThemedText type="small">{suggestion}</ThemedText>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.filterRow}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setFilterSheetVisible(true)}
          style={[styles.filterButton, { backgroundColor: theme.backgroundSelected, borderColor: theme.accent }]}>
          <ThemedText type="small">Filters · {activeFilterCount}</ThemedText>
        </Pressable>
        <ThemedText type="small" themeColor="textSecondary">
          Sort: {getSortLabel(filters.sortBy)}
        </ThemedText>
      </View>
      {activeLabels.length > 0 ? (
        <View style={styles.activeLabels}>
          {activeLabels.map((label) => (
            <View key={label} style={[styles.activeLabel, { backgroundColor: theme.backgroundSelected }]}>
              <ThemedText type="small" themeColor="textSecondary">{label}</ThemedText>
            </View>
          ))}
        </View>
      ) : null}
      {location || locationState ? (
        <View style={styles.locationRow}>
          <ThemedText type="small" themeColor="textSecondary" style={styles.locationMessage}>
            {location
              ? 'Distances use your current location.'
              : locationState === 'loading'
                ? 'Finding your location…'
                : locationState === 'denied'
                  ? 'Location permission denied. Distances are hidden.'
                  : locationState === 'unavailable'
                    ? 'Location services are unavailable.'
                    : 'Location is unavailable right now.'}
          </ThemedText>
          <Pressable
            accessibilityLabel="Refresh location"
            accessibilityRole="button"
            disabled={locationState === 'loading'}
            onPress={() => void requestLocation()}
            style={styles.locationRefresh}>
            <ThemedText type="small" themeColor="accent">
              {locationState === 'loading' ? 'Locating…' : 'Refresh location'}
            </ThemedText>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.resultsHeader}>
        <ThemedText type="subtitle" style={styles.resultsTitle}>
          {normalizedQuery || activeFilterCount > 0 ? 'Matching cafés' : 'Cafés to Explore'}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {normalizedQuery
            ? `${pagination.total} ${pagination.total === '1' ? 'café' : 'cafés'} for “${debouncedQuery.trim()}”`
            : `${pagination.total} ${pagination.total === '1' ? 'café' : 'cafés'} · browse all of our Chennai picks`}
          {activeFilterCount > 0 ? ` · ${activeFilterCount} active` : ''}
        </ThemedText>
        {isRefreshing && cafes.length > 0 ? (
          <ThemedText type="small" themeColor="textSecondary">Refreshing catalogue…</ThemedText>
        ) : null}
      </View>
    </>
  );

  return (
    <ScreenContainer>
      <FlatList
        ref={listRef}
        data={results}
        keyExtractor={(cafe) => cafe.id}
        renderItem={({ item }) => <CafeCard cafe={item} location={location} />}
        ListHeaderComponent={header}
        ListFooterComponent={
          <CafePagination
            page={pagination.page}
            totalPages={pagination.totalPages}
            hasPrevious={pagination.hasPrevious}
            hasNext={pagination.hasNext}
            onPageChange={(nextPage) => {
              setPage(nextPage);
              listRef.current?.scrollToOffset({ offset: 0, animated: true });
            }}
          />
        }
        ListEmptyComponent={
          isLoading ? (
            <View style={[styles.emptyState, { borderColor: theme.border }]}>
              <ThemedText type="subtitle" style={styles.emptyTitle}>Loading cafés…</ThemedText>
            </View>
          ) : hasError && cafes.length === 0 ? (
            <View style={[styles.emptyState, { borderColor: theme.border }]}>
              <ThemedText type="subtitle" style={styles.emptyTitle}>Couldn’t load cafés</ThemedText>
              <ThemedText type="default" themeColor="textSecondary" style={styles.emptyCopy}>Check your connection and try again.</ThemedText>
              <Pressable onPress={() => void refresh()} style={[styles.retryButton, { backgroundColor: theme.primary }]}>
                <ThemedText type="small" themeColor="textOnPrimary">Retry</ThemedText>
              </Pressable>
            </View>
          ) : (
            <View style={[styles.emptyState, { borderColor: theme.border }]}>
              <View style={[styles.emptyIcon, { backgroundColor: theme.backgroundSelected }]}>
                <SymbolView name={emptySearchIcon} size={24} tintColor={theme.accent} />
              </View>
              <ThemedText type="subtitle" style={styles.emptyTitle}>{normalizedQuery ? 'No cafés found' : 'No cafés to explore yet'}</ThemedText>
              <ThemedText type="default" themeColor="textSecondary" style={styles.emptyCopy}>
                {normalizedQuery ? 'Try another café name or area, or adjust active filters.' : 'Try adjusting or clearing active filters.'}
              </ThemedText>
            </View>
          )
        }
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={() => <View style={styles.cardSeparator} />}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews
        refreshing={isRefreshing && cafes.length > 0}
        onRefresh={() => void refresh()}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      />
      <CafeFilterSheet
        visible={filterSheetVisible}
        filters={filters}
        setFilters={setFilters}
        activeFilterCount={activeFilterCount}
        resultCount={Number(pagination.total) || 0}
        onClose={() => setFilterSheetVisible(false)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 24 },
  eyebrow: { letterSpacing: 1.5, marginBottom: 10 },
  heading: { fontSize: 32, lineHeight: 38, marginBottom: 20 },
  suggestions: { gap: 8, marginTop: -8, marginBottom: 12 },
  suggestionList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  suggestion: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  filterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 },
  filterButton: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
  activeLabels: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 9 },
  activeLabel: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  locationMessage: { flex: 1 },
  locationRefresh: { paddingVertical: 4 },
  resultsHeader: { marginTop: 28, marginBottom: 14, gap: 3 },
  resultsTitle: { fontSize: 23, lineHeight: 30 },
  cardSeparator: { height: 14 },
  emptyState: { alignItems: 'center', borderWidth: 1, borderRadius: 20, paddingHorizontal: 24, paddingVertical: 32 },
  emptyIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  emptyTitle: { fontSize: 21, lineHeight: 28 },
  emptyCopy: { marginTop: 6, textAlign: 'center' },
  retryButton: { borderRadius: 16, marginTop: 16, paddingHorizontal: 16, paddingVertical: 10 },
});
