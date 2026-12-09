import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import MapView, { Marker, type Region } from 'react-native-maps';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, type CafeBranch } from '@/api/client';
import { ThemedText } from '@/components/themed-text';
import { toMappableCafes } from '@/features/map-cafes';
import { useTheme } from '@/hooks/use-theme';

const chennaiRegion: Region = {
  latitude: 13.0827,
  longitude: 80.2707,
  latitudeDelta: 0.16,
  longitudeDelta: 0.16,
};

type LocationState = 'denied' | 'unavailable' | 'error' | null;

export default function MapScreen() {
  const theme = useTheme();
  const mapRef = useRef<MapView>(null);
  const [cafes, setCafes] = useState<CafeBranch[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [locationPermissionGranted, setLocationPermissionGranted] = useState(false);
  const [locationState, setLocationState] = useState<LocationState>(null);
  const mappableCafes = toMappableCafes(cafes);
  const missingCoordinateCount = cafes.length - mappableCafes.length;

  const loadCafes = useCallback(async () => {
    setIsLoading(true);
    setHasError(false);

    try {
      const response = await api.listCafes();
      setCafes(response.data);
    } catch {
      setHasError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCafes();
  }, [loadCafes]);

  const centerOnCurrentLocation = async () => {
    setLocationState(null);

    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setLocationPermissionGranted(false);
        setLocationState('denied');
        return;
      }

      if (!(await Location.hasServicesEnabledAsync())) {
        setLocationPermissionGranted(false);
        setLocationState('unavailable');
        return;
      }

      setLocationPermissionGranted(true);
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      mapRef.current?.animateToRegion(
        {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          latitudeDelta: 0.02,
          longitudeDelta: 0.02,
        },
        400
      );
    } catch {
      setLocationState('error');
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
      <MapView
        ref={mapRef}
        initialRegion={chennaiRegion}
        showsUserLocation={locationPermissionGranted}
        showsMyLocationButton={false}
        userLocationAnnotationTitle="Your location"
        style={StyleSheet.absoluteFill}>
        {mappableCafes.map((cafe) => (
          <Marker
            key={cafe.id}
            coordinate={{ latitude: cafe.latitude, longitude: cafe.longitude }}
            title={cafe.cafe.name}
            description={cafe.branchName ?? undefined}
            pinColor={theme.accent}
            onPress={() => router.push({ pathname: '/cafe/[id]', params: { id: cafe.id } })}
          />
        ))}
      </MapView>

      <SafeAreaView edges={['top']} pointerEvents="box-none" style={styles.overlay}>
        <View style={[styles.header, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View>
            <ThemedText type="title" style={styles.title}>
              Café Map
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Chennai
            </ThemedText>
          </View>
          <Pressable
            accessibilityLabel="Use my location"
            accessibilityRole="button"
            onPress={() => void centerOnCurrentLocation()}
            style={[styles.locationButton, { backgroundColor: theme.primary }]}>
            <ThemedText type="small" themeColor="textOnPrimary">
              Use my location
            </ThemedText>
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Open OpenStreetMap attribution and license"
          onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')}
          style={styles.attribution}>
          <ThemedText type="small" themeColor="textSecondary">
            Location data © OpenStreetMap contributors · ODbL 1.0
          </ThemedText>
        </Pressable>

        <View style={[styles.legend, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.legendItem}>
            <View style={styles.userLocationDot} />
            <ThemedText type="small">Your location</ThemedText>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.cafeMarkerDot, { backgroundColor: theme.accent }]} />
            <ThemedText type="small">Café</ThemedText>
          </View>
        </View>

        {stateMessage ? (
          <View style={[styles.notice, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <ThemedText type="small" themeColor="textSecondary">
              {stateMessage}
            </ThemedText>
          </View>
        ) : null}

        {isLoading ? (
          <MapNotice title="Loading cafés…" />
        ) : hasError ? (
          <MapNotice title="Couldn’t load cafés" actionLabel="Retry" onAction={() => void loadCafes()} />
        ) : cafes.length === 0 ? (
          <MapNotice title="No cafés yet" detail="Check back soon for new Chennai picks." />
        ) : mappableCafes.length === 0 ? (
          <MapNotice title="No map locations yet" detail="These cafés don’t have coordinates yet." />
        ) : missingCoordinateCount > 0 ? (
          <MapNotice
            title={`${missingCoordinateCount} ${missingCoordinateCount === 1 ? 'café is' : 'cafés are'} missing a map location`}
          />
        ) : null}
      </SafeAreaView>
    </View>
  );
}

type MapNoticeProps = {
  title: string;
  detail?: string;
  actionLabel?: string;
  onAction?: () => void;
};

function MapNotice({ title, detail, actionLabel, onAction }: MapNoticeProps) {
  const theme = useTheme();

  return (
    <View style={[styles.notice, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <ThemedText type="subtitle" style={styles.noticeTitle}>
        {title}
      </ThemedText>
      {detail ? (
        <ThemedText type="small" themeColor="textSecondary">
          {detail}
        </ThemedText>
      ) : null}
      {actionLabel && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} style={[styles.retryButton, { backgroundColor: theme.primary }]}>
          <ThemedText type="small" themeColor="textOnPrimary">
            {actionLabel}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  overlay: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  header: {
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 14,
  },
  title: {
    fontSize: 24,
    lineHeight: 29,
  },
  locationButton: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  attribution: {
    alignSelf: 'center',
    marginTop: 10,
    paddingHorizontal: 4,
  },
  legend: {
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: 14,
    flexDirection: 'row',
    gap: 12,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  legendItem: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  userLocationDot: {
    backgroundColor: '#1677ff',
    borderColor: '#ffffff',
    borderRadius: 7,
    borderWidth: 2,
    height: 14,
    width: 14,
  },
  cafeMarkerDot: {
    borderRadius: 5,
    height: 10,
    width: 10,
  },
  notice: {
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: 16,
    gap: 6,
    marginTop: 12,
    maxWidth: 420,
    padding: 16,
    width: '100%',
  },
  noticeTitle: {
    fontSize: 18,
    lineHeight: 24,
  },
  retryButton: {
    alignSelf: 'flex-start',
    borderRadius: 14,
    marginTop: 4,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
});
