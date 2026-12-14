import { Link } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { memo, type ComponentProps } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { shouldShowFavoriteControl } from '@/components/cafe-card-favorite';
import { CafeImage } from '@/components/cafe-image';
import { FavoriteButton } from '@/components/favorite-button';
import { ThemedText } from '@/components/themed-text';
import { Surface } from '@/components/ui/surface';
import { useTheme } from '@/hooks/use-theme';
import type { Cafe } from '@/data/mock-cafes';
import type { DiscoverCafe } from '@/features/discover/cafe-view-model';
import { distanceBetweenKm, type CafeLocation } from '@/utils/cafe-filters';

const icons = {
  star: { ios: 'star.fill', android: 'star', web: 'star' },
} as const satisfies Record<string, ComponentProps<typeof SymbolView>['name']>;

type CafeCardProps = {
  cafe: Cafe | DiscoverCafe;
  showFavorite?: boolean;
  location?: CafeLocation | null;
};

export const CafeCard = memo(function CafeCard({ cafe, location, showFavorite }: CafeCardProps) {
  const theme = useTheme();
  const isDiscoverCafe = 'city' in cafe;
  const canFavorite = shouldShowFavoriteControl(showFavorite);
  const area = isDiscoverCafe ? [cafe.area, cafe.city].filter(Boolean).join(' · ') : cafe.area;
  const { rating, reviewCount, priceLevel } = cafe;
  const distanceKm = isDiscoverCafe
    ? location && cafe.latitude !== null && cafe.longitude !== null
      ? distanceBetweenKm(location, { latitude: cafe.latitude, longitude: cafe.longitude })
      : null
    : cafe.distanceKm;
  const tags = isDiscoverCafe ? cafe.tags.map((tag) => tag.label) : cafe.tags;
  const isFeatured = isDiscoverCafe && cafe.featured;
  const imageUri = isDiscoverCafe
    ? cafe.primaryPhoto?.thumbnailUrl ?? cafe.primaryPhoto?.imageUrl
    : null;
  const metadata = [
    priceLevel === null ? null : '₹'.repeat(priceLevel),
    distanceKm === null ? null : `${distanceKm.toFixed(1)} km`,
    reviewCount === null ? null : `${reviewCount} reviews`,
  ].filter((value): value is string => value !== null);

  return (
    <Link href={{ pathname: '/cafe/[id]', params: { id: cafe.id } }} asChild>
      <Pressable
        accessibilityLabel={`View details for ${cafe.name}`}
        accessibilityRole="button"
        style={({ pressed }) => pressed && styles.pressed}>
        <Surface style={styles.card}>
          <View style={[styles.artwork, { backgroundColor: theme.backgroundSelected }]}>
            <CafeImage uri={imageUri} contentFit="cover" style={styles.artworkImage} />
            {isFeatured ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.featuredLabel}>
                A CAFETCH PICK
              </ThemedText>
            ) : null}
            {canFavorite ? <FavoriteButton cafe={cafe} style={styles.favoriteButton} /> : null}
          </View>

          <View style={styles.details}>
            <View style={styles.headingRow}>
              <View style={styles.nameBlock}>
                <ThemedText type="subtitle" style={styles.name}>
                  {cafe.name}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {area}
                </ThemedText>
              </View>
              {rating !== null ? (
                <View style={styles.rating}>
                  <SymbolView name={icons.star} size={15} tintColor={theme.accent} />
                  <ThemedText type="small" style={styles.ratingText}>
                    {rating.toFixed(1)}
                  </ThemedText>
                </View>
              ) : null}
            </View>

            {metadata.length > 0 ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.meta}>
                {metadata.join('  ·  ')}
              </ThemedText>
            ) : null}

            {tags.length > 0 ? (
              <View style={styles.tags}>
                {tags.map((tag) => (
                  <View key={tag} style={[styles.tag, { backgroundColor: theme.backgroundSelected }]}>
                    <ThemedText type="small" themeColor="textSecondary">
                      {tag}
                    </ThemedText>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        </Surface>
      </Pressable>
    </Link>
  );
});

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
  },
  pressed: {
    opacity: 0.82,
  },
  artwork: {
    aspectRatio: 3 / 2,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  artworkImage: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  featuredLabel: {
    position: 'absolute',
    top: 12,
    left: 12,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1,
  },
  favoriteButton: {
    position: 'absolute',
    top: 12,
    right: 12,
  },
  details: {
    padding: 16,
    gap: 10,
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  nameBlock: {
    flex: 1,
  },
  name: {
    fontSize: 20,
    lineHeight: 26,
  },
  rating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ratingText: {
    fontWeight: '700',
  },
  meta: {
    lineHeight: 20,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  tag: {
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
});
