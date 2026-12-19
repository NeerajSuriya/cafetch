import { Link } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { CafeCard } from '@/components/cafe-card';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { ScreenContainer } from '@/components/ui/screen-container';
import { Surface } from '@/components/ui/surface';
import { toDiscoverCafe } from '@/features/discover/cafe-view-model';
import { useCatalogue } from '@/hooks/use-catalogue';
import { useFavorites } from '@/hooks/use-favorites';

export default function SavedScreen() {
  const { favoriteIds, hasLoaded } = useFavorites();
  const savedQueryIds = useMemo(
    () => favoriteIds.filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)).join(','),
    [favoriteIds]
  );
  const { cafes, isLoading, hasError, refresh } = useCatalogue({
    ids: savedQueryIds,
    enabled: hasLoaded,
    loadAll: true,
  });
  const savedIds = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const savedCafes = useMemo(
    () => cafes.filter((cafe) => savedIds.has(cafe.id)).map(toDiscoverCafe),
    [cafes, savedIds]
  );
  const unresolvedCount = hasLoaded && !isLoading ? favoriteIds.length - savedCafes.length : 0;

  return (
    <ScreenContainer>
      <FlatList
        data={savedCafes}
        keyExtractor={(cafe) => cafe.id}
        renderItem={({ item }) => <CafeCard cafe={item} showFavorite />}
        ListHeaderComponent={
          <View style={styles.header}>
            <ThemedText type="small" themeColor="accent" style={styles.eyebrow}>YOUR COLLECTION</ThemedText>
            <ThemedText type="title">Saved cafés</ThemedText>
            <ThemedText type="default" themeColor="textSecondary" style={styles.subtitle}>
              Your favourite spots, ready when you are.
            </ThemedText>
          </View>
        }
        ListEmptyComponent={
          !hasLoaded || isLoading ? (
            <View style={styles.centered}><ThemedText type="default" themeColor="textSecondary">Loading saved cafés…</ThemedText></View>
          ) : hasError && cafes.length === 0 ? (
            <Surface style={styles.emptyState}>
              <ThemedText type="subtitle" style={styles.emptyTitle}>Saved cafés couldn’t load</ThemedText>
              <ThemedText type="default" themeColor="textSecondary" style={styles.emptyCopy}>Check your connection and try again.</ThemedText>
              <Button label="Retry" onPress={() => void refresh()} />
            </Surface>
          ) : unresolvedCount > 0 ? (
            <UnresolvedSavedCafes count={unresolvedCount} />
          ) : (
            <EmptySavedCafes />
          )
        }
        ListFooterComponent={
          savedCafes.length > 0 && unresolvedCount > 0 ? <UnresolvedSavedCafes count={unresolvedCount} /> : undefined
        }
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
        showsVerticalScrollIndicator={false}
      />
    </ScreenContainer>
  );
}

function EmptySavedCafes() {
  return (
    <Surface style={styles.emptyState}>
      <ThemedText type="subtitle" style={styles.emptyTitle}>No saved cafés yet</ThemedText>
      <ThemedText type="default" themeColor="textSecondary" style={styles.emptyCopy}>Save a place you love and it will appear here.</ThemedText>
      <Link href="/explore" asChild><Button label="Discover cafés" /></Link>
    </Surface>
  );
}

function UnresolvedSavedCafes({ count }: { count: number }) {
  return (
    <Surface style={styles.emptyState}>
      <ThemedText type="subtitle" style={styles.emptyTitle}>{count === 1 ? 'One saved café is unavailable' : `${count} saved cafés are unavailable`}</ThemedText>
      <ThemedText type="default" themeColor="textSecondary" style={styles.emptyCopy}>
        {count === 1 ? 'Its saved ID is still kept and will reappear if it is published again.' : 'Their saved IDs are still kept and will reappear if they are published again.'}
      </ThemedText>
      <Link href="/explore" asChild><Button label="Discover cafés" /></Link>
    </Surface>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingBottom: 24 },
  header: { marginBottom: 30 },
  eyebrow: { letterSpacing: 1.5, marginBottom: 10 },
  subtitle: { marginTop: 8 },
  separator: { height: 14 },
  centered: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32 },
  emptyState: { alignItems: 'center', padding: 24 },
  emptyTitle: { fontSize: 21, lineHeight: 28 },
  emptyCopy: { marginTop: 8, marginBottom: 20, textAlign: 'center' },
});
