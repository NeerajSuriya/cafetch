import { Link } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { api, type CafeBranch } from '@/api/client';
import { ThemedText } from '@/components/themed-text';
import { ScreenContainer } from '@/components/ui/screen-container';
import { Surface } from '@/components/ui/surface';
import { mapCafeName, toMappableCafes } from '@/features/map-cafes';
import { useTheme } from '@/hooks/use-theme';

export default function MapScreen() {
  const theme = useTheme();
  const [cafes, setCafes] = useState<CafeBranch[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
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

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ThemedText type="small" themeColor="accent" style={styles.eyebrow}>
          CAFÉ MAP / CHENNAI
        </ThemedText>
        <ThemedText type="title">Café Map</ThemedText>
        <ThemedText type="default" themeColor="textSecondary" style={styles.subtitle}>
          Maps are available in the mobile app. Browse cafés with published locations here.
        </ThemedText>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Open OpenStreetMap attribution and license"
          onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')}
          style={styles.attribution}>
          <ThemedText type="small" themeColor="textSecondary">
            Location data © OpenStreetMap contributors · ODbL 1.0
          </ThemedText>
        </Pressable>

        {isLoading ? (
          <MapState title="Loading cafés…" />
        ) : hasError ? (
          <MapState title="Couldn’t load cafés" actionLabel="Retry" onAction={() => void loadCafes()} />
        ) : cafes.length === 0 ? (
          <MapState title="No cafés yet" detail="Check back soon for new Chennai picks." />
        ) : mappableCafes.length === 0 ? (
          <MapState title="No map locations yet" detail="These cafés don’t have coordinates yet." />
        ) : (
          <>
            {missingCoordinateCount > 0 ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.missingCoordinates}>
                {missingCoordinateCount} {missingCoordinateCount === 1 ? 'café is' : 'cafés are'} missing a map location.
              </ThemedText>
            ) : null}
            <View style={styles.cafeList}>
              {mappableCafes.map((cafe) => (
                <Link key={cafe.id} href={{ pathname: '/cafe/[id]', params: { id: cafe.id } }} asChild>
                  <Pressable accessibilityRole="button" accessibilityLabel={`View details for ${mapCafeName(cafe)}`}>
                    <Surface style={[styles.cafe, { borderColor: theme.border }]}>
                      <ThemedText type="subtitle">{mapCafeName(cafe)}</ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {[cafe.area, cafe.city].filter(Boolean).join(' · ')}
                      </ThemedText>
                    </Surface>
                  </Pressable>
                </Link>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </ScreenContainer>
  );
}

type MapStateProps = {
  title: string;
  detail?: string;
  actionLabel?: string;
  onAction?: () => void;
};

function MapState({ title, detail, actionLabel, onAction }: MapStateProps) {
  const theme = useTheme();

  return (
    <Surface style={[styles.state, { borderColor: theme.border }]}>
      <ThemedText type="subtitle">{title}</ThemedText>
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
    </Surface>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 14,
    paddingBottom: 24,
  },
  eyebrow: {
    letterSpacing: 1.2,
  },
  subtitle: {
    marginTop: -6,
  },
  attribution: {
    marginTop: -6,
    paddingVertical: 4,
  },
  state: {
    borderWidth: 1,
    gap: 6,
    marginTop: 10,
    padding: 20,
  },
  retryButton: {
    alignSelf: 'flex-start',
    borderRadius: 14,
    marginTop: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  missingCoordinates: {
    marginTop: 10,
  },
  cafeList: {
    gap: 10,
  },
  cafe: {
    borderWidth: 1,
    padding: 16,
  },
});
