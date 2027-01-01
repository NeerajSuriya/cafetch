import { Link } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { memo, useState, type ComponentProps } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import { shouldShowFavoriteControl } from '@/components/cafe-card-favorite';
import { CafeActionsMenu } from '@/components/cafe-actions-menu';
import { CafeImage } from '@/components/cafe-image';
import { CafePreviewSheet } from '@/components/cafe-preview-sheet';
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
  const photoPages = isDiscoverCafe
    ? cafe.photos.length > 0
      ? cafe.photos
      : cafe.primaryPhoto
        ? [cafe.primaryPhoto]
        : [null]
    : [null];
  const photoCount = isDiscoverCafe ? (cafe.photos.length || (cafe.primaryPhoto ? 1 : 0)) : 0;
  const [currentPhotoIndex, setCurrentPhotoIndex] = useState(0);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [artworkSize, setArtworkSize] = useState({ width: 0, height: 0 });
  const safePhotoIndex = Math.max(0, Math.min(currentPhotoIndex, photoPages.length - 1));
  const metadata = [
    priceLevel === null ? null : '₹'.repeat(priceLevel),
    distanceKm === null ? null : `${distanceKm.toFixed(1)} km`,
    reviewCount === null ? null : `${reviewCount} reviews`,
  ].filter((value): value is string => value !== null);

  const card = (
    <Pressable
      accessibilityLabel={`${isDiscoverCafe ? 'Preview' : 'View details for'} ${cafe.name}`}
      accessibilityRole="button"
      onPress={isDiscoverCafe ? () => setPreviewVisible(true) : undefined}
      style={({ pressed }) => pressed && styles.pressed}>
        <Surface style={styles.card}>
          <View
            onLayout={({ nativeEvent: { layout } }) => {
              setArtworkSize((current) =>
                current.width === layout.width && current.height === layout.height
                  ? current
                  : { width: layout.width, height: layout.height }
              );
            }}
            style={[styles.artwork, { backgroundColor: theme.backgroundSelected }]}>
            <ScrollView
              accessibilityLabel={
                photoCount > 1
                  ? `${cafe.name} photos, ${safePhotoIndex + 1} of ${photoCount}`
                  : `${cafe.name} photo`
              }
              decelerationRate="fast"
              horizontal
              nestedScrollEnabled
              onMomentumScrollEnd={(event: NativeSyntheticEvent<NativeScrollEvent>) => {
                const width = event.nativeEvent.layoutMeasurement.width;
                const nextIndex = width > 0 ? Math.round(event.nativeEvent.contentOffset.x / width) : 0;
                setCurrentPhotoIndex(Math.max(0, Math.min(nextIndex, photoPages.length - 1)));
              }}
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              style={styles.photoScroller}>
              {photoPages.map((photo, index) => (
                <View
                  key={`${photo?.imageUrl ?? 'placeholder'}-${index}`}
                  style={[
                    styles.photoPage,
                    artworkSize.width > 0 ? { width: artworkSize.width, height: artworkSize.height } : null,
                  ]}>
                  <CafeImage
                    uri={photo?.thumbnailUrl ?? photo?.imageUrl}
                    contentFit="cover"
                    loading={index === safePhotoIndex ? 'eager' : 'lazy'}
                    priority={index === safePhotoIndex ? 'high' : 'low'}
                    style={styles.artworkImage}
                  />
                </View>
              ))}
            </ScrollView>
            {isFeatured ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.featuredLabel}>
                A CAFETCH PICK
              </ThemedText>
            ) : null}
            {photoCount > 1 ? (
              <View pointerEvents="none" style={styles.pagination}>
                {photoPages.map((_, index) => (
                  <View
                    key={index}
                    style={[
                      styles.dot,
                      {
                        backgroundColor: index === safePhotoIndex ? theme.accent : theme.surface,
                        borderColor: theme.border,
                      },
                    ]}
                  />
                ))}
              </View>
            ) : null}
            {canFavorite ? <FavoriteButton cafe={cafe} style={styles.favoriteButton} /> : null}
            {isDiscoverCafe ? <CafeActionsMenu cafeId={cafe.id} cafeName={cafe.name} style={styles.actionsButton} /> : null}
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
  );

  return (
    <>
      {isDiscoverCafe ? card : <Link href={{ pathname: '/cafe/[id]', params: { id: cafe.id } }} asChild>{card}</Link>}
      {isDiscoverCafe && previewVisible ? (
        <CafePreviewSheet
          cafe={cafe}
          location={location}
          onClose={() => setPreviewVisible(false)}
          visible
        />
      ) : null}
    </>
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
  photoScroller: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  photoPage: {
    width: '100%',
    aspectRatio: 3 / 2,
    flexGrow: 0,
    flexShrink: 0,
  },
  artworkImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  pagination: {
    position: 'absolute',
    bottom: 12,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 5,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    borderWidth: 1,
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
  actionsButton: {
    position: 'absolute',
    top: 12,
    right: 58,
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
