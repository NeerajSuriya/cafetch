import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { CafeCard } from '@/components/cafe-card';
import { CafeFilterSheet } from '@/components/cafe-filter-sheet';
import { CafePagination } from '@/components/cafe-pagination';
import { CafeSearchBar } from '@/components/cafe-search-bar';
import { ThemedText } from '@/components/themed-text';
import { ScreenContainer } from '@/components/ui/screen-container';
import { Surface } from '@/components/ui/surface';
import {
  countActiveDiscoverFilters,
  getAvailableAreas,
  getPopularAreas,
  paginateDiscoverCafes,
  toDiscoverCafe,
} from '@/features/discover/cafe-view-model';
import { applyCatalogueCuration } from '@/features/curation/catalogue-curation';
import { useCafeLocation } from '@/hooks/use-cafe-location';
import { useCafeModeration } from '@/hooks/use-cafe-moderation';
import { CATALOGUE_PAGE_SIZE, useCatalogue } from '@/hooks/use-catalogue';
import { useCafeFilters } from '@/hooks/use-cafe-filters';
import { useTheme } from '@/hooks/use-theme';
import { getActiveCafeFilterLabels, getSortLabel } from '@/utils/cafe-filters';
import { registerDiscoverScrollHandler } from '@/utils/discover-scroll';

const icons = {
  arrow: { ios: 'arrow.up.right', android: 'north_east', web: 'north_east' },
} as const satisfies Record<string, ComponentProps<typeof SymbolView>['name']>;

const quickFilters = ['Rating', 'Budget', 'Parking'];

export default function ExploreScreen() {
  const theme = useTheme();
  const listRef = useRef<FlatList<ReturnType<typeof toDiscoverCafe>>>(null);
  const { filters, setFilters } = useCafeFilters();
  const { location, state: locationState, requestLocation } = useCafeLocation();
  const { hiddenIds, isHidden, unhideCafe } = useCafeModeration();
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [showAllAreas, setShowAllAreas] = useState(false);
  const [page, setPage] = useState(1);
  const activeFilterCount = countActiveDiscoverFilters(filters);
  const tagFilter = filters.aestheticTags.join(',');
  const hasLocation = location !== null;
  const { cafes, isLoading, isRefreshing, hasError, isStale, refresh } = useCatalogue({
    city: 'Chennai',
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
    () => applyCatalogueCuration(cafes, { hideFromDiscover: true }).map(toDiscoverCafe),
    [cafes]
  );
  const allAreas = useMemo(() => getAvailableAreas(discoverCafes), [discoverCafes]);
  const popularAreas = useMemo(() => getPopularAreas(discoverCafes), [discoverCafes]);
  const displayedAreas = showAllAreas ? allAreas : popularAreas;
  const visibleCafes = useMemo(() => discoverCafes.filter((cafe) => !isHidden(cafe.id)), [discoverCafes, isHidden]);
  const { data: filteredCafes, pagination } = useMemo(
    () => paginateDiscoverCafes(visibleCafes, page, CATALOGUE_PAGE_SIZE),
    [visibleCafes, page]
  );
  const activeLabels = getActiveCafeFilterLabels(filters);

  useEffect(() => {
    setPage(1);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [filters.minRating, filters.maxPriceLevel, filters.maxDistanceKm, tagFilter, filters.parkingOnly, filters.openNow, filters.sortBy, location?.latitude, location?.longitude]);

  useEffect(
    () =>
      registerDiscoverScrollHandler(() => {
        listRef.current?.scrollToOffset({ offset: 0, animated: true });
      }),
    []
  );

  const header = (
    <>
      <View style={styles.header}>
        <ThemedText type="small" themeColor="accent" style={styles.eyebrow}>
          CAFETCH  /  CHENNAI
        </ThemedText>
        <ThemedText type="title" style={styles.heading}>
          Find your coffee spot.
        </ThemedText>
        <ThemedText type="default" themeColor="textSecondary" style={styles.subtitle}>
          Discover cafés worth exploring.
        </ThemedText>
      </View>

      <CafeSearchBar mode="launcher" onPress={() => router.push('/search')} />

      <View style={styles.filterHeading}>
        <ThemedText type="small" themeColor="textSecondary">
          FILTER CAFÉS
        </ThemedText>
        <Pressable
          accessibilityRole="button"
          onPress={() => setFilterSheetVisible(true)}
          style={styles.activeFilterButton}>
          <ThemedText type="small" themeColor="accent">
            {activeFilterCount} active
          </ThemedText>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterList}>
        <Pressable
          accessibilityLabel={`Open filters, ${activeFilterCount} active`}
          accessibilityRole="button"
          onPress={() => setFilterSheetVisible(true)}
          style={[styles.filterChip, { backgroundColor: theme.backgroundSelected, borderColor: theme.accent }]}>
          <ThemedText type="small">Filters · {activeFilterCount}</ThemedText>
        </Pressable>
        {quickFilters.map((filter) => {
          const selected =
            (filter === 'Rating' && filters.minRating !== null) ||
            (filter === 'Budget' && filters.maxPriceLevel !== null) ||
            (filter === 'Parking' && filters.parkingOnly);
          const value =
            filter === 'Rating' && filters.minRating !== null
              ? ` ${filters.minRating.toFixed(1)}+`
              : filter === 'Budget' && filters.maxPriceLevel !== null
                ? ` ${'₹'.repeat(filters.maxPriceLevel)} max`
                : '';

          return (
            <Pressable
              key={filter}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setFilterSheetVisible(true)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: selected ? theme.backgroundSelected : theme.surface,
                  borderColor: selected ? theme.accent : theme.border,
                },
              ]}>
              <ThemedText type="small" themeColor={selected ? 'text' : 'textSecondary'}>
                {filter}{value}
              </ThemedText>
            </Pressable>
          );
        })}
      </ScrollView>
      {hiddenIds.length > 0 ? (
        <View style={styles.hiddenNotice}>
          <ThemedText type="small" themeColor="textSecondary">A café is hidden from your Discover feed.</ThemedText>
          <Pressable onPress={() => void unhideCafe(hiddenIds[0])} accessibilityRole="button"><ThemedText type="small" themeColor="accent">Undo</ThemedText></Pressable>
        </View>
      ) : null}
      {activeLabels.length > 0 || filters.sortBy !== 'recommended' ? (
        <View style={styles.activeLabels}>
          {[...activeLabels, `Sort: ${getSortLabel(filters.sortBy)}`].map((label) => (
            <View key={label} style={[styles.activeLabel, { backgroundColor: theme.backgroundSelected }]}>
              <ThemedText type="small" themeColor="textSecondary">
                {label}
              </ThemedText>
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

      <View style={styles.section}>
        <View style={styles.areaHeader}>
          <ThemedText type="subtitle" style={styles.sectionTitle}>
            Popular Areas
          </ThemedText>
          {allAreas.length > popularAreas.length ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowAllAreas((current) => !current)}
              style={styles.viewAllButton}>
              <ThemedText type="small" themeColor="accent">
                {showAllAreas ? 'Show popular areas' : 'View all areas'}
              </ThemedText>
            </Pressable>
          ) : null}
        </View>
        {isLoading ? (
          <Surface style={styles.areaLoading}>
            <ActivityIndicator color={theme.accent} />
            <ThemedText type="small" themeColor="textSecondary">
              Loading areas…
            </ThemedText>
          </Surface>
        ) : displayedAreas.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalList}>
            {displayedAreas.map((area, index) => (
              <Pressable
                key={area}
                accessibilityLabel={`Search cafés in ${area}`}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/search', params: { area } })}
                style={({ pressed }) => pressed && styles.pressed}>
                <Surface style={styles.areaCard}>
                  <View style={styles.cardTopline}>
                    <ThemedText type="small" themeColor="accent" style={styles.cardEyebrow}>
                      {String(index + 1).padStart(2, '0')}  /  CHENNAI
                    </ThemedText>
                    <SymbolView name={icons.arrow} size={16} tintColor={theme.textSecondary} />
                  </View>
                  <ThemedText type="subtitle" style={styles.areaName}>
                    {area}
                  </ThemedText>
                </Surface>
              </Pressable>
            ))}
          </ScrollView>
        ) : (
          <Surface style={styles.dataEmpty}>
            <ThemedText type="subtitle">{hasError ? 'Areas unavailable' : 'No areas available yet'}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {hasError ? 'Retry the café catalogue to load areas.' : 'Published cafés will appear here when available.'}
            </ThemedText>
          </Surface>
        )}
      </View>

      <View style={styles.sectionHeader}>
        <ThemedText type="subtitle" style={styles.sectionTitle}>
          Cafés to Explore
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {pagination.total} {pagination.total === '1' ? 'café' : 'cafés'}
        </ThemedText>
      </View>
      {isStale ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.cacheNotice}>
          Showing saved cafés while we refresh the catalogue.
        </ThemedText>
      ) : null}
      {isRefreshing && cafes.length > 0 ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.cacheNotice}>
          Refreshing catalogue…
        </ThemedText>
      ) : null}
    </>
  );

  return (
    <ScreenContainer>
      <FlatList
        ref={listRef}
        data={filteredCafes}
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
            <View style={[styles.noCafes, { borderColor: theme.border }]}>
              <ThemedText type="subtitle" style={styles.noCafesTitle}>Loading cafés…</ThemedText>
            </View>
          ) : hasError && cafes.length === 0 ? (
            <View style={[styles.noCafes, { borderColor: theme.border }]}>
              <ThemedText type="subtitle" style={styles.noCafesTitle}>Couldn’t load cafés</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">Check your connection and try again.</ThemedText>
              <Pressable onPress={() => void refresh()} style={[styles.retryButton, { backgroundColor: theme.primary }]}>
                <ThemedText type="small" themeColor="textOnPrimary">Retry</ThemedText>
              </Pressable>
            </View>
          ) : (
            <View style={[styles.noCafes, { borderColor: theme.border }]}>
              <ThemedText type="subtitle" style={styles.noCafesTitle}>No cafés match</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">Try adjusting or clearing your filters.</ThemedText>
            </View>
          )
        }
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={() => <View style={styles.cardSeparator} />}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews
        refreshing={isRefreshing && cafes.length > 0}
        onRefresh={() => void refresh()}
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
  listContent: { paddingBottom: 24 },
  header: { marginBottom: 22 },
  eyebrow: { letterSpacing: 1.5, marginBottom: 10 },
  heading: { fontSize: 34, lineHeight: 40, maxWidth: 360 },
  subtitle: { marginTop: 8 },
  filterHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 },
  activeFilterButton: { paddingHorizontal: 8, paddingVertical: 4 },
  filterList: { gap: 8, paddingTop: 6, paddingBottom: 2 },
  filterChip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 9 },
  activeLabels: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 9 },
  hiddenNotice: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  activeLabel: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  locationMessage: { flex: 1 },
  locationRefresh: { paddingVertical: 4 },
  section: { marginTop: 30 },
  sectionHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 30 },
  areaHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  viewAllButton: { paddingVertical: 4, paddingLeft: 12 },
  sectionTitle: { fontSize: 23, lineHeight: 30, marginBottom: 14 },
  horizontalList: { gap: 12, paddingRight: 24 },
  pressed: { opacity: 0.78 },
  dataEmpty: { gap: 6, padding: 20 },
  areaLoading: { alignItems: 'center', gap: 8, padding: 20 },
  areaCard: { width: 164, minHeight: 122, padding: 16, justifyContent: 'space-between' },
  cardTopline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardEyebrow: { fontSize: 10, lineHeight: 14, letterSpacing: 1 },
  areaName: { fontSize: 19, lineHeight: 25 },
  cardSeparator: { height: 14 },
  noCafes: { borderWidth: 1, borderRadius: 20, padding: 24, gap: 6, alignItems: 'center' },
  noCafesTitle: { fontSize: 20, lineHeight: 26 },
  retryButton: { borderRadius: 16, marginTop: 8, paddingHorizontal: 16, paddingVertical: 10 },
  cacheNotice: { marginTop: -7, marginBottom: 10 },
});
