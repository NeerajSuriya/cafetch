import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map as MapLibreView,
  Marker,
  type CameraRef,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CafeFilterSheet } from '@/components/cafe-filter-sheet';
import { ThemedText } from '@/components/themed-text';
import { filterDiscoverCafes, toDiscoverCafe, countActiveDiscoverFilters } from '@/features/discover/cafe-view-model';
import { mapCafeName, toMappableCafes } from '@/features/map-cafes';
import { useCafeLocation } from '@/hooks/use-cafe-location';
import { useCatalogue } from '@/hooks/use-catalogue';
import { useCafeFilters } from '@/hooks/use-cafe-filters';
import { useTheme } from '@/hooks/use-theme';

const openFreeMapStyle = 'https://tiles.openfreemap.org/styles/liberty';
const chennaiCenter: [number, number] = [80.2707, 13.0827];
const chennaiZoom = 11;
const mapPageSize = 100;
const mapBoundsDebounceMs = 300;
const initialChennaiBounds = {
  minLatitude: 12.78,
  maxLatitude: 13.39,
  minLongitude: 79.95,
  maxLongitude: 80.58,
};

type MapBounds = typeof initialChennaiBounds;

function normalizeBounds(event: ViewStateChangeEvent): MapBounds {
  const [west, south, east, north] = event.bounds;
  return {
    minLatitude: Number(south.toFixed(4)),
    maxLatitude: Number(north.toFixed(4)),
    minLongitude: Number(west.toFixed(4)),
    maxLongitude: Number(east.toFixed(4)),
  };
}

export default function MapScreen() {
  const theme = useTheme();
  const cameraRef = useRef<CameraRef>(null);
  const boundsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [mapBounds, setMapBounds] = useState<MapBounds>(initialChennaiBounds);
  const { filters, setFilters } = useCafeFilters();
  const { cafes, isLoading, isRefreshing, hasError, refresh } = useCatalogue({
    city: 'Chennai',
    pageSize: mapPageSize,
    ...mapBounds,
  });
  const queueMapBounds = useCallback((nextBounds: MapBounds) => {
    if (boundsTimerRef.current) clearTimeout(boundsTimerRef.current);
    boundsTimerRef.current = setTimeout(() => {
      setMapBounds(nextBounds);
      boundsTimerRef.current = null;
    }, mapBoundsDebounceMs);
  }, []);
  const { location, state: locationState, requestLocation } = useCafeLocation();
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [showUserLocation, setShowUserLocation] = useState(false);
  const discoverCafes = useMemo(() => cafes.map(toDiscoverCafe), [cafes]);
  const filteredIds = useMemo(
    () => new Set(filterDiscoverCafes(discoverCafes, filters, location).map((cafe) => cafe.id)),
    [discoverCafes, filters, location]
  );
  const visibleCafes = useMemo(
    () => cafes.filter((cafe) => filteredIds.has(cafe.id)),
    [cafes, filteredIds]
  );
  const mappableCafes = useMemo(() => toMappableCafes(visibleCafes), [visibleCafes]);
  const cafeLabelData = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: mappableCafes.map((cafe) => ({
        type: 'Feature' as const,
        id: cafe.id,
        properties: { name: mapCafeName(cafe) },
        geometry: {
          type: 'Point' as const,
          coordinates: [cafe.longitude, cafe.latitude] as [number, number],
        },
      })),
    }),
    [mappableCafes]
  );
  const missingCoordinateCount = visibleCafes.length - mappableCafes.length;
  const activeFilterCount = countActiveDiscoverFilters(filters);

  useEffect(() => () => {
    if (boundsTimerRef.current) clearTimeout(boundsTimerRef.current);
  }, []);

  useEffect(() => {
    if (location && showUserLocation) {
      cameraRef.current?.easeTo({
        center: [location.longitude, location.latitude],
        zoom: 14,
        duration: 400,
      });
    }
  }, [location, showUserLocation]);

  const centerOnCurrentLocation = async () => {
    setShowUserLocation(true);
    const nextLocation = await requestLocation();
    if (nextLocation) {
      cameraRef.current?.easeTo({
        center: [nextLocation.longitude, nextLocation.latitude],
        zoom: 14,
        duration: 400,
      });
    }
  };

  const stateMessage =
    locationState === 'denied'
      ? 'Location permission was denied. Café markers are still available.'
      : locationState === 'unavailable'
        ? 'Location services are unavailable. Café markers are still available.'
        : locationState === 'error'
          ? 'Couldn’t get your location. Please try again.'
          : null;

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <MapLibreView
        mapStyle={openFreeMapStyle}
        attribution
        logo
        onRegionDidChange={(event) => queueMapBounds(normalizeBounds(event.nativeEvent))}
        style={StyleSheet.absoluteFill}>
        <Camera initialViewState={{ center: chennaiCenter, zoom: chennaiZoom }} ref={cameraRef} />
        <GeoJSONSource id="cafe-labels" data={cafeLabelData}>
          <Layer
            id="cafe-name-labels"
            type="symbol"
            minzoom={17}
            layout={{
              'text-field': ['get', 'name'],
              'text-font': ['Noto Sans Regular'],
              'text-size': 14,
              'text-anchor': 'left',
              'text-offset': [1.2, 0],
              'text-allow-overlap': false,
              'text-ignore-placement': false,
            }}
            paint={{
              'text-color': theme.text,
              'text-halo-color': theme.surface,
              'text-halo-width': 2,
              'text-halo-blur': 0.2,
            }}
          />
        </GeoJSONSource>
        {mappableCafes.map((cafe) => (
          <Marker
            key={cafe.id}
            id={cafe.id}
            lngLat={[cafe.longitude, cafe.latitude]}
            onPress={() => router.push({ pathname: '/cafe/[id]', params: { id: cafe.id } })}>
            <View style={[styles.marker, { backgroundColor: theme.accent, borderColor: theme.surface }]} />
          </Marker>
        ))}
        {showUserLocation && location ? (
          <Marker id="user-location" lngLat={[location.longitude, location.latitude]}>
            <View style={[styles.userLocationMarker, { backgroundColor: theme.primary, borderColor: theme.surface }]} />
          </Marker>
        ) : null}
      </MapLibreView>

      <SafeAreaView edges={['top']} pointerEvents="box-none" style={styles.overlay}>
        <View style={[styles.header, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View>
            <ThemedText type="title" style={styles.title}>Café Map</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {mappableCafes.length} of {cafes.length} cafés shown
            </ThemedText>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open filters, ${activeFilterCount} active`}
              onPress={() => setFilterSheetVisible(true)}
              style={[styles.smallButton, { borderColor: theme.border, backgroundColor: theme.backgroundSelected }]}>
              <ThemedText type="small">Filters · {activeFilterCount}</ThemedText>
            </Pressable>
            <Pressable
              accessibilityLabel="Use my location"
              accessibilityRole="button"
              onPress={() => void centerOnCurrentLocation()}
              style={[styles.locationButton, { backgroundColor: theme.primary }]}>
              <ThemedText type="small" themeColor="textOnPrimary">Locate</ThemedText>
            </Pressable>
          </View>
        </View>

        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Open OpenFreeMap attribution and license"
          onPress={() => void Linking.openURL('https://openfreemap.org/')}
          style={styles.attribution}>
          <ThemedText type="small" themeColor="textSecondary">
            OpenFreeMap © OpenMapTiles · Data from OpenStreetMap
          </ThemedText>
        </Pressable>

        {stateMessage ? (
          <View style={[styles.notice, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <ThemedText type="small" themeColor="textSecondary">{stateMessage}</ThemedText>
          </View>
        ) : null}

        {isLoading ? (
          <MapNotice title="Loading cafés…" />
        ) : hasError && cafes.length === 0 ? (
          <MapNotice title="Couldn’t load cafés" actionLabel="Retry" onAction={() => void refresh()} />
        ) : cafes.length === 0 ? (
          <MapNotice title="No cafés yet" detail="Check back soon for new Chennai picks." />
        ) : visibleCafes.length === 0 ? (
          <MapNotice title="No cafés match" detail="Try adjusting the active filters." />
        ) : missingCoordinateCount > 0 ? (
          <MapNotice title={`${missingCoordinateCount} ${missingCoordinateCount === 1 ? 'café is' : 'cafés are'} missing a map location`} />
        ) : isRefreshing ? (
          <MapNotice title="Refreshing catalogue…" />
        ) : null}
      </SafeAreaView>
      <CafeFilterSheet
        visible={filterSheetVisible}
        filters={filters}
        setFilters={setFilters}
        activeFilterCount={activeFilterCount}
        resultCount={visibleCafes.length}
        onClose={() => setFilterSheetVisible(false)}
      />
    </View>
  );
}

type MapNoticeProps = { title: string; detail?: string; actionLabel?: string; onAction?: () => void };

function MapNotice({ title, detail, actionLabel, onAction }: MapNoticeProps) {
  const theme = useTheme();
  return (
    <View style={[styles.notice, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <ThemedText type="subtitle" style={styles.noticeTitle}>{title}</ThemedText>
      {detail ? <ThemedText type="small" themeColor="textSecondary">{detail}</ThemedText> : null}
      {actionLabel && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} style={[styles.retryButton, { backgroundColor: theme.primary }]}>
          <ThemedText type="small" themeColor="textOnPrimary">{actionLabel}</ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  overlay: { flex: 1, paddingHorizontal: 16, paddingTop: 12 },
  header: { alignItems: 'center', borderWidth: 1, borderRadius: 20, flexDirection: 'row', justifyContent: 'space-between', padding: 14 },
  title: { fontSize: 24, lineHeight: 29 },
  headerActions: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  smallButton: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 9, paddingVertical: 9 },
  locationButton: { borderRadius: 14, paddingHorizontal: 11, paddingVertical: 10 },
  attribution: { alignSelf: 'center', marginTop: 10, paddingHorizontal: 4 },
  marker: { borderWidth: 3, borderRadius: 10, height: 20, width: 20 },
  userLocationMarker: { borderWidth: 3, borderRadius: 9, height: 18, width: 18 },
  notice: { alignSelf: 'center', borderWidth: 1, borderRadius: 16, gap: 6, marginTop: 12, maxWidth: 420, padding: 16, width: '100%' },
  noticeTitle: { fontSize: 18, lineHeight: 24 },
  retryButton: { alignSelf: 'flex-start', borderRadius: 14, marginTop: 4, paddingHorizontal: 14, paddingVertical: 9 },
});
