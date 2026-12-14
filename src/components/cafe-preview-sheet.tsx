import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState, type ComponentProps } from 'react';
import {
  Alert,
  FlatList,
  Linking,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CafeImage } from '@/components/cafe-image';
import { FavoriteButton } from '@/components/favorite-button';
import { ThemedText } from '@/components/themed-text';
import type { DiscoverCafe } from '@/features/discover/cafe-view-model';
import { useTheme } from '@/hooks/use-theme';
import { distanceBetweenKm, type CafeLocation } from '@/utils/cafe-filters';

const icons = {
  arrow: { ios: 'arrow.right', android: 'arrow_forward', web: 'arrow_forward' },
  directions: { ios: 'location.fill', android: 'directions', web: 'directions' },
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
  const { width: windowWidth } = useWindowDimensions();
  const photoWidth = Math.max(windowWidth - 40, 1);
  const photoPages = cafe.photos.length > 0 ? cafe.photos : cafe.primaryPhoto ? [cafe.primaryPhoto] : [null];
  const photoCount = cafe.photos.length || (cafe.primaryPhoto ? 1 : 0);
  const [currentPhotoIndex, setCurrentPhotoIndex] = useState(0);
  const distanceKm =
    location && cafe.latitude !== null && cafe.longitude !== null
      ? distanceBetweenKm(location, { latitude: cafe.latitude, longitude: cafe.longitude })
      : null;
  const address = [cafe.address, cafe.area, cafe.city].filter(Boolean).join(', ');
  const directionsDestination =
    cafe.latitude !== null && cafe.longitude !== null ? `${cafe.latitude},${cafe.longitude}` : address;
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

  const openDirections = async () => {
    try {
      await Linking.openURL(
        `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(directionsDestination)}`
      );
    } catch {
      Alert.alert('Directions unavailable', 'Please try again in a moment.');
    }
  };

  const viewDetails = () => {
    onClose();
    router.push({ pathname: '/cafe/[id]', params: { id: cafe.id } });
  };

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.modalRoot}>
        <Pressable accessibilityLabel="Close café preview" accessibilityRole="button" onPress={onClose} style={styles.backdrop} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.surface,
              borderColor: theme.border,
              paddingBottom: Math.max(insets.bottom, 16),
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
            showsHorizontalScrollIndicator={false}
            getItemLayout={(_data, index) => ({ length: photoWidth, offset: photoWidth * index, index })}
            onMomentumScrollEnd={(event) => updatePhotoIndex(event, photoWidth, photoPages.length, setCurrentPhotoIndex)}
            renderItem={({ item, index }) => (
              <View style={{ width: photoWidth }}>
                <CafeImage
                  uri={item?.thumbnailUrl ?? item?.imageUrl}
                  contentFit="cover"
                  loading={index === safePhotoIndex ? 'eager' : 'lazy'}
                  priority={index === safePhotoIndex ? 'high' : 'low'}
                  style={styles.photo}
                />
              </View>
            )}
          />
          {photoCount > 1 ? (
            <View pointerEvents="none" style={styles.photoOverlay}>
              <ThemedText type="small" style={styles.counterText}>
                {safePhotoIndex + 1}/{photoCount}
              </ThemedText>
            </View>
          ) : null}

          <View style={styles.content}>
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

            <View style={styles.actions}>
              <View style={styles.saveAction}>
                <FavoriteButton cafe={cafe} />
                <ThemedText type="small">Save</ThemedText>
              </View>
              <PreviewAction icon={icons.directions} label="Directions" onPress={() => void openDirections()} />
              <PreviewAction icon={icons.arrow} label="Full details" onPress={viewDetails} />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

type PreviewActionProps = {
  icon: ComponentProps<typeof SymbolView>['name'];
  label: string;
  onPress: () => void;
};

function PreviewAction({ icon, label, onPress }: PreviewActionProps) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.action, { borderColor: theme.border }, pressed && styles.pressed]}>
      <SymbolView name={icon} size={17} tintColor={theme.primary} />
      <ThemedText type="small">{label}</ThemedText>
    </Pressable>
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
    maxHeight: '88%',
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
  photo: {
    width: '100%',
    height: 210,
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
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  saveAction: {
    alignItems: 'center',
    gap: 3,
  },
  action: {
    minHeight: 46,
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 6,
  },
  pressed: {
    opacity: 0.72,
  },
});
