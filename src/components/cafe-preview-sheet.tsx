import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import {
  FlatList,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, type CafePhotoSummary } from '@/api/client';
import { CafeImage } from '@/components/cafe-image';
import { CafeLocationActions } from '@/components/cafe-location-actions';
import { PhotoGalleryModal } from '@/components/photo-gallery-modal';
import { ThemedText } from '@/components/themed-text';
import type { DiscoverCafe } from '@/features/discover/cafe-view-model';
import { useTheme } from '@/hooks/use-theme';
import { distanceBetweenKm, type CafeLocation } from '@/utils/cafe-filters';

const icons = {
  star: { ios: 'star.fill', android: 'star', web: 'star' },
} as const satisfies Record<string, ComponentProps<typeof SymbolView>['name']>;

type CafePreviewSheetProps = {
  visible: boolean;
  cafe: DiscoverCafe;
  location?: CafeLocation | null;
  onClose: () => void;
};

export function CafePreviewSheet({ cafe, location, onClose, visible }: CafePreviewSheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [photoWidth, setPhotoWidth] = useState(0);
  const [currentPhotoIndex, setCurrentPhotoIndex] = useState(0);
  const [fullscreenVisible, setFullscreenVisible] = useState(false);
  const [detailPhotos, setDetailPhotos] = useState<CafePhotoSummary[] | null>(null);

  useEffect(() => {
    let active = true;
    if (cafe.photos.length > 1) {
      setDetailPhotos(cafe.photos);
      return () => {
        active = false;
      };
    }

    setDetailPhotos(null);
    void api
      .getCafe(cafe.id)
      .then((response) => {
        if (active) setDetailPhotos(response.data.photos);
      })
      .catch(() => {
        // The catalogue photos remain available when the detail request fails.
      });

    return () => {
      active = false;
    };
  }, [cafe.id, cafe.photos]);

  const availablePhotos = detailPhotos ?? cafe.photos;
  const photoPages = availablePhotos.length > 0 ? availablePhotos : cafe.primaryPhoto ? [cafe.primaryPhoto] : [null];
  const photoCount = availablePhotos.length || (cafe.primaryPhoto ? 1 : 0);
  const galleryPhotos = photoPages.filter((photo): photo is NonNullable<typeof photo> => photo !== null);
  const distanceKm =
    location && cafe.latitude !== null && cafe.longitude !== null
      ? distanceBetweenKm(location, { latitude: cafe.latitude, longitude: cafe.longitude })
      : null;
  const address = [cafe.address, cafe.area, cafe.city].filter(Boolean).join(', ');
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gestureState) =>
          gestureState.dy > 8 && Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
        onPanResponderRelease: (_event, gestureState) => {
          if (gestureState.dy > 72) {
            onClose();
          }
        },
      }),
    [onClose]
  );
  const safePhotoIndex = Math.min(currentPhotoIndex, Math.max(photoPages.length - 1, 0));

  const viewDetails = () => {
    onClose();
    router.push({ pathname: '/cafe/[id]', params: { id: cafe.id } });
  };

  return (
    <>
      <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.modalRoot}>
        <Pressable accessibilityLabel="Close café preview" accessibilityRole="button" onPress={onClose} style={styles.backdrop} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.surface,
              borderColor: theme.border,
              paddingBottom: Math.max(insets.bottom + 8, 20),
            },
          ]}>
          <View {...panResponder.panHandlers} style={styles.dragArea}>
            <View style={[styles.handle, { backgroundColor: theme.border }]} />
          </View>
          <FlatList
            data={photoPages}
            horizontal
            pagingEnabled
            initialNumToRender={1}
            maxToRenderPerBatch={2}
            windowSize={3}
            keyExtractor={(photo, index) => `${photo?.imageUrl ?? 'placeholder'}-${index}`}
            onLayout={({ nativeEvent: { layout } }) => {
              setPhotoWidth((current) => (current === layout.width ? current : layout.width));
            }}
            showsHorizontalScrollIndicator={false}
            getItemLayout={
              photoWidth > 0 ? (_data, index) => ({ length: photoWidth, offset: photoWidth * index, index }) : undefined
            }
            onMomentumScrollEnd={(event) =>
              updatePhotoIndex(event, event.nativeEvent.layoutMeasurement.width, photoPages.length, setCurrentPhotoIndex)
            }
            renderItem={({ item, index }) => (
              <Pressable
                accessibilityLabel={`Open photo ${index + 1} of ${Math.max(photoCount, 1)} fullscreen`}
                accessibilityRole="button"
                onPress={() => setFullscreenVisible(true)}
                style={[styles.photoPage, { width: photoWidth > 0 ? photoWidth : '100%' }]}>
                <CafeImage
                  uri={item?.thumbnailUrl ?? item?.imageUrl}
                  contentFit="cover"
                  loading={index === safePhotoIndex ? 'eager' : 'lazy'}
                  priority={index === safePhotoIndex ? 'high' : 'low'}
                  style={styles.photo}
                />
              </Pressable>
            )}
          />
          {photoCount > 1 ? (
            <>
              <View pointerEvents="none" style={styles.photoOverlay}>
                <ThemedText type="small" style={styles.counterText}>
                  {safePhotoIndex + 1}/{photoCount}
                </ThemedText>
              </View>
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
            </>
          ) : null}

          <ScrollView
            bounces={false}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            style={styles.contentScroll}>
            <View style={styles.headingRow}>
              <View style={styles.headingCopy}>
                <ThemedText type="title" style={styles.name}>
                  {cafe.name}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {[cafe.branchName, cafe.area, cafe.city].filter(Boolean).join(' · ')}
                </ThemedText>
              </View>
              {cafe.rating !== null ? (
                <View style={styles.rating}>
                  <SymbolView name={icons.star} size={16} tintColor={theme.accent} />
                  <ThemedText type="small" style={styles.ratingText}>
                    {cafe.rating.toFixed(1)}
                  </ThemedText>
                </View>
              ) : null}
            </View>

            <ThemedText type="small" themeColor="textSecondary">
              {[cafe.priceLevel === null ? null : '₹'.repeat(cafe.priceLevel), distanceKm === null ? null : `${distanceKm.toFixed(1)} km`]
                .filter(Boolean)
                .join('  ·  ')}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.address}>
              {address}
            </ThemedText>

            <CafeLocationActions
              cafe={{ id: cafe.id, name: cafe.name }}
              context="preview"
              address={cafe.address}
              area={cafe.area}
              city={cafe.city}
              latitude={cafe.latitude}
              longitude={cafe.longitude}
              googlePlaceId={cafe.googlePlaceId}
              onFullDetails={viewDetails}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
    <PhotoGalleryModal
      initialIndex={safePhotoIndex}
      onClose={() => setFullscreenVisible(false)}
      onIndexChange={setCurrentPhotoIndex}
      photos={galleryPhotos}
      visible={fullscreenVisible}
    />
  </>
  );
}

function updatePhotoIndex(
  event: NativeSyntheticEvent<NativeScrollEvent>,
  itemWidth: number,
  photoCount: number,
  setPhotoIndex: (index: number) => void
) {
  const nextIndex = itemWidth > 0 ? Math.round(event.nativeEvent.contentOffset.x / itemWidth) : 0;
  setPhotoIndex(Math.max(0, Math.min(nextIndex, photoCount - 1)));
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(20, 14, 10, 0.42)',
  },
  sheet: {
    maxHeight: '92%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    paddingTop: 4,
    overflow: 'hidden',
  },
  dragArea: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
  },
  photoPage: {
    height: 210,
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  photoOverlay: {
    position: 'absolute',
    top: 190,
    right: 12,
    borderRadius: 14,
    paddingHorizontal: 9,
    paddingVertical: 5,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
  },
  counterText: {
    color: '#FFFFFF',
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
  contentScroll: {
    flexShrink: 1,
  },
  content: {
    padding: 20,
    gap: 10,
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  headingCopy: {
    flex: 1,
    gap: 4,
  },
  name: {
    fontSize: 26,
    lineHeight: 32,
  },
  rating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ratingText: {
    fontWeight: '700',
  },
  address: {
    lineHeight: 20,
  },
});
