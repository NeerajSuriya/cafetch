import Constants, { AppOwnership } from 'expo-constants';
import { Link } from 'expo-router';
import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { Linking, FlatList, Pressable, StyleSheet, View } from 'react-native';

import { CafeFilterSheet } from '@/components/cafe-filter-sheet';
import { ThemedText } from '@/components/themed-text';
import { ScreenContainer } from '@/components/ui/screen-container';
import { Surface } from '@/components/ui/surface';
import { filterDiscoverCafes, toDiscoverCafe, countActiveDiscoverFilters } from '@/features/discover/cafe-view-model';
import { mapCafeName, toMappableCafes } from '@/features/map-cafes';
import { useCafeLocation } from '@/hooks/use-cafe-location';
import { useCatalogue } from '@/hooks/use-catalogue';
import { useCafeFilters } from '@/hooks/use-cafe-filters';
import { useTheme } from '@/hooks/use-theme';

function ExpoGoMapScreen() {
  const theme = useTheme();
  const { filters, setFilters } = useCafeFilters();
  const { cafes, isLoading, isRefreshing, hasError, refresh } = useCatalogue({
    city: 'Chennai',
    pageSize: 100,
  });
  const { location, state: locationState, requestLocation } = useCafeLocation();
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const discoverCafes = useMemo(() => cafes.map(toDiscoverCafe), [cafes]);
  const filteredIds = useMemo(
    () => new Set(filterDiscoverCafes(discoverCafes, filters, location).map((cafe) => cafe.id)),
    [discoverCafes, filters, location]
  );
  const visibleCafes = useMemo(() => cafes.filter((cafe) => filteredIds.has(cafe.id)), [cafes, filteredIds]);
  const mappableCafes = useMemo(() => toMappableCafes(visibleCafes), [visibleCafes]);
  const missingCoordinateCount = visibleCafes.length - mappableCafes.length;
  const activeFilterCount = countActiveDiscoverFilters(filters);

  useEffect(() => {
    if ((filters.maxDistanceKm !== null || filters.sortBy === 'nearest') && !location && !locationState) {
      void requestLocation();
    }
  }, [filters.maxDistanceKm, filters.sortBy, location, locationState, requestLocation]);

  return (
    <ScreenContainer>
      <FlatList
        data={mappableCafes}
        keyExtractor={(cafe) => cafe.id}
        renderItem={({ item: cafe }) => (
          <Link href={{ pathname: '/cafe/[id]', params: { id: cafe.id } }} asChild>
            <Pressable accessibilityRole="button" accessibilityLabel={`View details for ${mapCafeName(cafe)}`}>
              <Surface style={[styles.cafe, { borderColor: theme.border }]}>
                <ThemedText type="subtitle">{mapCafeName(cafe)}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {[cafe.area, cafe.city].filter(Boolean).join(' · ')}
                </ThemedText>
              </Surface>
            </Pressable>
          </Link>
        )}
        ListHeaderComponent={
          <>
            <ThemedText type="small" themeColor="accent" style={styles.eyebrow}>CAFÉ MAP / CHENNAI</ThemedText>
            <View style={styles.titleRow}>
              <View style={styles.titleCopy}>
                <ThemedText type="title">Café Map</ThemedText>
                <ThemedText type="default" themeColor="textSecondary" style={styles.subtitle}>
                  Browse {mappableCafes.length} cafés with published locations.
                </ThemedText>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => setFilterSheetVisible(true)}
                style={[styles.filterButton, { backgroundColor: theme.backgroundSelected, borderColor: theme.accent }]}>
                <ThemedText type="small">Filters · {activeFilterCount}</ThemedText>
              </Pressable>
            </View>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Open OpenStreetMap attribution and license"
              onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')}
              style={styles.attribution}>
              <ThemedText type="small" themeColor="textSecondary">Location data © OpenStreetMap contributors · ODbL 1.0</ThemedText>
            </Pressable>
            {filters.maxDistanceKm !== null && !location ? (
              <ThemedText type="small" themeColor="textSecondary">
                {locationState ? 'Location is unavailable, so distance results are hidden.' : 'Getting your location for distance results…'}
              </ThemedText>
            ) : null}
            {isRefreshing && cafes.length > 0 ? <ThemedText type="small" themeColor="textSecondary">Refreshing catalogue…</ThemedText> : null}
            {missingCoordinateCount > 0 ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.missingCoordinates}>
                {missingCoordinateCount} {missingCoordinateCount === 1 ? 'café is' : 'cafés are'} missing a map location.
              </ThemedText>
            ) : null}
          </>
        }
        ListEmptyComponent={
          isLoading ? (
            <MapState title="Loading cafés…" />
          ) : hasError && cafes.length === 0 ? (
            <MapState title="Couldn’t load cafés" actionLabel="Retry" onAction={() => void refresh()} />
          ) : cafes.length === 0 ? (
            <MapState title="No cafés yet" detail="Check back soon for new Chennai picks." />
          ) : visibleCafes.length === 0 ? (
            <MapState title="No cafés match" detail="Try adjusting the active filters." />
          ) : (
            <MapState title="No map locations yet" detail="These cafés don’t have coordinates yet." />
          )
        }
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        windowSize={7}
        refreshing={isRefreshing && cafes.length > 0}
        onRefresh={() => void refresh()}
        showsVerticalScrollIndicator={false}
      />
      <CafeFilterSheet
        visible={filterSheetVisible}
        filters={filters}
        setFilters={setFilters}
        activeFilterCount={activeFilterCount}
        resultCount={visibleCafes.length}
        onClose={() => setFilterSheetVisible(false)}
      />
    </ScreenContainer>
  );
}

type MapStateProps = { title: string; detail?: string; actionLabel?: string; onAction?: () => void };

function MapState({ title, detail, actionLabel, onAction }: MapStateProps) {
  const theme = useTheme();
  return (
    <Surface style={[styles.state, { borderColor: theme.border }]}>
      <ThemedText type="subtitle">{title}</ThemedText>
      {detail ? <ThemedText type="small" themeColor="textSecondary">{detail}</ThemedText> : null}
      {actionLabel && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} style={[styles.retryButton, { backgroundColor: theme.primary }]}>
          <ThemedText type="small" themeColor="textOnPrimary">{actionLabel}</ThemedText>
        </Pressable>
      ) : null}
    </Surface>
  );
}

function loadNativeMapScreen(): ComponentType | null {
  if (Constants.appOwnership === AppOwnership.Expo) return null;

  // Expo Go does not ship MLRNCameraModule, so keep MapLibre out of its evaluated module graph.
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- runtime-gated to standalone native builds
    return require('../components/native-map-screen').default as ComponentType;
  } catch (error) {
    console.warn('[Cafetch] Native MapLibre is unavailable; using the Expo Go map fallback.', error);
    return null;
  }
}

const NativeMapScreen = loadNativeMapScreen();

export default function MapScreen() {
  return NativeMapScreen ? <NativeMapScreen /> : <ExpoGoMapScreen />;
}

const styles = StyleSheet.create({
  content: { gap: 10, paddingBottom: 24 },
  eyebrow: { letterSpacing: 1.2 },
  titleRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  titleCopy: { flex: 1, gap: 4 },
  subtitle: { marginTop: -2 },
  filterButton: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 11, paddingVertical: 9 },
  attribution: { marginTop: -2, paddingVertical: 4 },
  state: { borderWidth: 1, gap: 6, marginTop: 10, padding: 20 },
  retryButton: { alignSelf: 'flex-start', borderRadius: 14, marginTop: 6, paddingHorizontal: 14, paddingVertical: 9 },
  missingCoordinates: { marginTop: 2 },
  separator: { height: 10 },
  cafe: { borderWidth: 1, padding: 16 },
});
