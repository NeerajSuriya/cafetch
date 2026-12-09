import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import { CafeCard } from '@/components/cafe-card';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { ScreenContainer } from '@/components/ui/screen-container';
import { Surface } from '@/components/ui/surface';
import { toDiscoverCafe, type DiscoverCafe } from '@/features/discover/cafe-view-model';
import { resolveSavedCafes } from '@/features/saved/saved-cafes';
import { useFavorites } from '@/hooks/use-favorites';

export default function SavedScreen() {
  const { favoriteIds, hasLoaded } = useFavorites();
  const [cafes, setCafes] = useState<DiscoverCafe[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [unresolvedIds, setUnresolvedIds] = useState<string[]>([]);
  const [requestVersion, setRequestVersion] = useState(0);

  useEffect(() => {
    if (!hasLoaded) {
      return;
    }

    let active = true;

    const loadSavedCafes = async () => {
      setIsLoading(true);
      setHasError(false);

      if (favoriteIds.length === 0) {
        setCafes([]);
        setUnresolvedIds([]);
        setIsLoading(false);
        return;
      }

      const resolution = await resolveSavedCafes(favoriteIds, api.getCafe);

      if (!active) {
        return;
      }

      setCafes(resolution.cafes.map(toDiscoverCafe));
      setUnresolvedIds(resolution.unresolvedIds);
      setHasError(resolution.failedIds.length > 0);
      setIsLoading(false);
    };

    void loadSavedCafes();

    return () => {
      active = false;
    };
  }, [favoriteIds, hasLoaded, requestVersion]);

  const retry = () => setRequestVersion((version) => version + 1);

  return (
    <ScreenContainer>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <ThemedText type="small" themeColor="accent" style={styles.eyebrow}>
            YOUR COLLECTION
          </ThemedText>
          <ThemedText type="title">Saved cafés</ThemedText>
          <ThemedText type="default" themeColor="textSecondary" style={styles.subtitle}>
            Your favourite spots, ready when you are.
          </ThemedText>
        </View>

        {!hasLoaded || isLoading ? (
          <View style={styles.centered}>
            <ThemedText type="default" themeColor="textSecondary">
              Loading saved cafés…
            </ThemedText>
          </View>
        ) : (
          <>
            {hasError ? (
              <Surface style={styles.emptyState}>
                <ThemedText type="subtitle" style={styles.emptyTitle}>
                  Some saved cafés couldn’t load
                </ThemedText>
                <ThemedText type="default" themeColor="textSecondary" style={styles.emptyCopy}>
                  Check your connection and try again.
                </ThemedText>
                <Button label="Retry" onPress={retry} />
              </Surface>
            ) : null}
            {cafes.length > 0 ? (
              <View style={styles.cafeList}>
                {cafes.map((cafe) => (
                  <CafeCard key={cafe.id} cafe={cafe} showFavorite />
                ))}
                {unresolvedIds.length > 0 ? <UnresolvedSavedCafes count={unresolvedIds.length} /> : null}
              </View>
            ) : unresolvedIds.length > 0 ? (
              <UnresolvedSavedCafes count={unresolvedIds.length} />
            ) : hasError ? null : (
              <Surface style={styles.emptyState}>
                <ThemedText type="subtitle" style={styles.emptyTitle}>
                  No saved cafés yet
                </ThemedText>
                <ThemedText type="default" themeColor="textSecondary" style={styles.emptyCopy}>
                  Save a place you love and it will appear here.
                </ThemedText>
                <Link href="/explore" asChild>
                  <Button label="Discover cafés" />
                </Link>
              </Surface>
            )}
          </>
        )}
      </ScrollView>
    </ScreenContainer>
  );
}

function UnresolvedSavedCafes({ count }: { count: number }) {
  return (
    <Surface style={styles.emptyState}>
      <ThemedText type="subtitle" style={styles.emptyTitle}>
        {count === 1 ? 'One saved café is unavailable' : `${count} saved cafés are unavailable`}
      </ThemedText>
      <ThemedText type="default" themeColor="textSecondary" style={styles.emptyCopy}>
        {count === 1
          ? 'Its saved ID is still kept and will reappear if it is published again.'
          : 'Their saved IDs are still kept and will reappear if they are published again.'}
      </ThemedText>
      <Link href="/explore" asChild>
        <Button label="Discover cafés" />
      </Link>
    </Surface>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 24,
  },
  header: {
    marginBottom: 30,
  },
  eyebrow: {
    letterSpacing: 1.5,
    marginBottom: 10,
  },
  subtitle: {
    marginTop: 8,
  },
  cafeList: {
    gap: 14,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyState: {
    alignItems: 'center',
    padding: 24,
  },
  emptyTitle: {
    fontSize: 21,
    lineHeight: 28,
  },
  emptyCopy: {
    marginTop: 8,
    marginBottom: 20,
    textAlign: 'center',
  },
});
