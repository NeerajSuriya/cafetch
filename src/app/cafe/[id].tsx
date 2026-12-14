import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useCallback, useEffect, useState, type ComponentProps } from 'react';
import {
  Alert,
  FlatList,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import { ApiError, api, type CafeDetailResponse } from '@/api/client';
import { CafeImage } from '@/components/cafe-image';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { ScreenContainer } from '@/components/ui/screen-container';
import { Surface } from '@/components/ui/surface';
import { MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const icons = {
  back: { ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' },
  close: { ios: 'xmark', android: 'close', web: 'close' },
  coffee: { ios: 'cup.and.saucer.fill', android: 'coffee', web: 'coffee' },
  star: { ios: 'star.fill', android: 'star', web: 'star' },
  distance: { ios: 'location.fill', android: 'location_on', web: 'location_on' },
  parking: { ios: 'parkingsign.circle.fill', android: 'local_parking', web: 'local_parking' },
} as const satisfies Record<string, ComponentProps<typeof SymbolView>['name']>;

type DetailCafe = CafeDetailResponse['data'];

export default function CafeDetailsScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const cafeId = Array.isArray(id) ? id[0] : id;
  const theme = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const galleryWidth = Math.min(Math.max(windowWidth - 48, 1), MaxContentWidth - 48);
  const [cafe, setCafe] = useState<DetailCafe | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<'not-found' | 'request' | null>(null);
  const [currentPhotoIndex, setCurrentPhotoIndex] = useState(0);
  const [fullscreenVisible, setFullscreenVisible] = useState(false);

  const loadCafe = useCallback(async () => {
    if (!cafeId) {
      setCafe(null);
      setError('not-found');
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const response = await api.getCafe(cafeId);
      setCafe(response.data);
    } catch (requestError) {
      setCafe(null);
      setError(requestError instanceof ApiError && requestError.status === 404 ? 'not-found' : 'request');
    } finally {
      setIsLoading(false);
    }
  }, [cafeId]);

  useEffect(() => {
    setCurrentPhotoIndex(0);
    setFullscreenVisible(false);
    void loadCafe();
  }, [loadCafe]);

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/explore');
    }
  };

  if (isLoading) {
    return (
      <ScreenContainer contentStyle={styles.centeredContent}>
        <ThemedText type="subtitle">Loading café…</ThemedText>
      </ScreenContainer>
    );
  }

  if (error === 'not-found') {
    return (
      <ScreenContainer contentStyle={styles.centeredContent}>
        <ThemedText type="subtitle">Café not found</ThemedText>
        <ThemedText type="default" themeColor="textSecondary" style={styles.notFoundCopy}>
          This café may no longer be in our list.
        </ThemedText>
        <Button label="Browse cafés" onPress={() => router.replace('/explore')} style={styles.notFoundButton} />
      </ScreenContainer>
    );
  }

  if (error || !cafe) {
    return (
      <ScreenContainer contentStyle={styles.centeredContent}>
        <ThemedText type="subtitle">Couldn’t load café</ThemedText>
        <ThemedText type="default" themeColor="textSecondary" style={styles.notFoundCopy}>
          Check your connection and try again.
        </ThemedText>
        <Button label="Retry" onPress={() => void loadCafe()} style={styles.notFoundButton} />
      </ScreenContainer>
    );
  }

  const photos = cafe.photos;
  const primaryPhoto = photos.find((photo) => photo.isPrimary) ?? photos[0];
  const safePhotoIndex = Math.min(currentPhotoIndex, Math.max(photos.length - 1, 0));
  const location = [cafe.address, cafe.area, cafe.city].filter(Boolean).join(', ');
  const branchLocation = [cafe.branchName, cafe.area, cafe.city].filter(Boolean).join(' · ');
  const directionsDestination =
    cafe.latitude !== null && cafe.longitude !== null ? `${cafe.latitude},${cafe.longitude}` : location;
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(directionsDestination)}`;

  const updatePhotoIndex = (event: NativeSyntheticEvent<NativeScrollEvent>, itemWidth: number) => {
    const nextIndex = Math.round(event.nativeEvent.contentOffset.x / itemWidth);
    setCurrentPhotoIndex(Math.max(0, Math.min(nextIndex, photos.length - 1)));
  };

  const openDirections = async () => {
    try {
      await Linking.openURL(directionsUrl);
    } catch {
      Alert.alert('Directions unavailable', 'Please try again in a moment.');
    }
  };

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Pressable
          accessibilityLabel="Go back"
          accessibilityRole="button"
          onPress={goBack}
          style={({ pressed }) => [
            styles.backButton,
            { backgroundColor: theme.surface, borderColor: theme.border },
            pressed && styles.pressed,
          ]}>
          <SymbolView name={icons.back} size={20} tintColor={theme.text} />
          <ThemedText type="small">Back</ThemedText>
        </Pressable>

        <Surface style={styles.hero}>
          <View style={[styles.heroArtwork, { backgroundColor: theme.backgroundSelected }]}>
            {photos.length > 0 ? (
              <>
                <FlatList
                  data={photos}
                  horizontal
                  pagingEnabled
                  initialNumToRender={1}
                  maxToRenderPerBatch={2}
                  windowSize={3}
                  keyExtractor={(photo) => photo.id}
                  showsHorizontalScrollIndicator={false}
                  getItemLayout={(_data, index) => ({ length: galleryWidth, offset: galleryWidth * index, index })}
                  onMomentumScrollEnd={(event) => updatePhotoIndex(event, galleryWidth)}
                  renderItem={({ item, index }) => (
                    <Pressable
                      accessibilityLabel={`Open photo ${index + 1} of ${photos.length} fullscreen`}
                      accessibilityRole="button"
                      onPress={() => setFullscreenVisible(true)}
                      style={{ width: galleryWidth }}>
                      <CafeImage
                        uri={item.thumbnailUrl ?? item.imageUrl}
                        contentFit="cover"
                        loading={index === safePhotoIndex ? 'eager' : 'lazy'}
                        priority={index === safePhotoIndex ? 'high' : 'low'}
                        style={styles.heroImage}
                      />
                    </Pressable>
                  )}
                />
                <View pointerEvents="none" style={styles.photoCounter}>
                  <ThemedText type="small" style={styles.photoCounterText}>
                    {safePhotoIndex + 1}/{photos.length}
                  </ThemedText>
                </View>
              </>
            ) : (
              <CafeImage uri={primaryPhoto?.imageUrl} contentFit="cover" style={styles.heroImage} />
            )}
          </View>

          <View style={styles.heroDetails}>
            <View style={styles.titleBlock}>
              <ThemedText type="title" style={styles.name}>
                {cafe.cafe.name}
              </ThemedText>
              <ThemedText type="default" themeColor="textSecondary">
                {branchLocation}
              </ThemedText>
            </View>

            {cafe.ratingValue !== null || cafe.priceLevel !== null ? (
              <View style={[styles.stats, { borderColor: theme.border }]}>
                {cafe.ratingValue !== null ? (
                  <DetailStat icon={icons.star} label="Rating" value={cafe.ratingValue.toFixed(1)} themeColor={theme.accent} />
                ) : null}
                {cafe.priceLevel !== null ? (
                  <DetailStat icon={icons.coffee} label="Price" value={'₹'.repeat(cafe.priceLevel)} themeColor={theme.accent} />
                ) : null}
              </View>
            ) : null}
            {cafe.reviewCount !== null ? (
              <ThemedText type="small" themeColor="textSecondary">
                Based on {cafe.reviewCount} {cafe.reviewCount === 1 ? 'review' : 'reviews'}
              </ThemedText>
            ) : null}
          </View>
        </Surface>

        {cafe.editorialSummary || cafe.tags.length > 0 ? (
          <View style={styles.section}>
            <ThemedText type="subtitle" style={styles.sectionTitle}>
              The vibe
            </ThemedText>
            {cafe.editorialSummary ? (
              <ThemedText type="default" themeColor="textSecondary" style={styles.summary}>
                {cafe.editorialSummary}
              </ThemedText>
            ) : null}
            {cafe.tags.length > 0 ? (
              <View style={styles.tags}>
                {cafe.tags.map((tag) => (
                  <View key={tag.id} style={[styles.tag, { backgroundColor: theme.backgroundSelected }]}>
                    <ThemedText type="small">{tag.label}</ThemedText>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        <Surface style={styles.infoCard}>
          {cafe.parkingAvailable !== null ? (
            <>
              <InfoRow
                icon={icons.parking}
                title="Parking"
                detail={cafe.parkingAvailable ? 'Parking available' : 'No parking available'}
                iconColor={theme.accent}
              />
              <View style={[styles.divider, { backgroundColor: theme.border }]} />
            </>
          ) : null}
          <InfoRow icon={icons.distance} title="Location" detail={location} iconColor={theme.accent} />
        </Surface>

        <Button label="Get directions" onPress={() => void openDirections()} style={styles.directionsButton} />
      </ScrollView>

      <Modal
        visible={fullscreenVisible && photos.length > 0}
        animationType="fade"
        presentationStyle="fullScreen"
        onRequestClose={() => setFullscreenVisible(false)}>
        <View style={styles.fullscreen}>
          <Pressable
            accessibilityLabel="Close photo viewer"
            accessibilityRole="button"
            onPress={() => setFullscreenVisible(false)}
            style={styles.closeButton}>
            <SymbolView name={icons.close} size={24} tintColor="#FFFFFF" />
          </Pressable>
          <FlatList
            data={photos}
            horizontal
            pagingEnabled
            initialScrollIndex={safePhotoIndex}
            initialNumToRender={1}
            maxToRenderPerBatch={2}
            windowSize={3}
            keyExtractor={(photo) => `fullscreen-${photo.id}`}
            showsHorizontalScrollIndicator={false}
            getItemLayout={(_data, index) => ({ length: windowWidth, offset: windowWidth * index, index })}
            onMomentumScrollEnd={(event) => updatePhotoIndex(event, windowWidth)}
            renderItem={({ item, index }) => (
              <View style={{ width: windowWidth }}>
                <ZoomablePhoto uri={item.imageUrl} isVisible={index === safePhotoIndex} />
              </View>
            )}
          />
          <View pointerEvents="none" style={styles.fullscreenCounter}>
            <ThemedText type="small" style={styles.photoCounterText}>
              {safePhotoIndex + 1} / {photos.length}
            </ThemedText>
          </View>
        </View>
      </Modal>
    </ScreenContainer>
  );
}

type ZoomablePhotoProps = {
  uri: string;
  isVisible: boolean;
};

function ZoomablePhoto({ isVisible, uri }: ZoomablePhotoProps) {
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const pinch = Gesture.Pinch()
    .onStart(() => {
      savedScale.value = scale.value;
    })
    .onUpdate((event) => {
      scale.value = Math.min(Math.max(savedScale.value * event.scale, 1), 4);
    });
  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      scale.value = withTiming(scale.value > 1 ? 1 : 2.5);
    });
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, doubleTap)}>
      <Animated.View style={[styles.zoomViewport, animatedStyle]}>
        <CafeImage
          uri={uri}
          contentFit="contain"
          loading={isVisible ? 'eager' : 'lazy'}
          priority={isVisible ? 'high' : 'low'}
          style={styles.fullscreenImage}
        />
      </Animated.View>
    </GestureDetector>
  );
}

type DetailStatProps = {
  icon: ComponentProps<typeof SymbolView>['name'];
  label: string;
  value: string;
  themeColor: string;
};

function DetailStat({ icon, label, value, themeColor }: DetailStatProps) {
  return (
    <View style={styles.stat}>
      <SymbolView name={icon} size={18} tintColor={themeColor} />
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText type="small" style={styles.statValue}>
        {value}
      </ThemedText>
    </View>
  );
}

type InfoRowProps = {
  icon: ComponentProps<typeof SymbolView>['name'];
  title: string;
  detail: string;
  iconColor: string;
};

function InfoRow({ icon, title, detail, iconColor }: InfoRowProps) {
  return (
    <View style={styles.infoRow}>
      <View style={styles.infoIcon}>
        <SymbolView name={icon} size={20} tintColor={iconColor} />
      </View>
      <View style={styles.infoCopy}>
        <ThemedText type="small">{title}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {detail}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  centeredContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  notFoundCopy: {
    marginTop: 8,
    textAlign: 'center',
  },
  notFoundButton: {
    marginTop: 24,
  },
  content: {
    paddingBottom: 24,
  },
  backButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 20,
  },
  pressed: {
    opacity: 0.75,
  },
  hero: {
    overflow: 'hidden',
  },
  heroArtwork: {
    aspectRatio: 3 / 2,
    overflow: 'hidden',
  },
  heroImage: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  photoCounter: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    borderRadius: 14,
    paddingHorizontal: 9,
    paddingVertical: 5,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
  },
  photoCounterText: {
    color: '#FFFFFF',
  },
  heroDetails: {
    padding: 20,
    gap: 14,
  },
  titleBlock: {
    gap: 4,
  },
  name: {
    fontSize: 30,
    lineHeight: 36,
  },
  stats: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    paddingVertical: 14,
  },
  stat: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  statValue: {
    fontWeight: '700',
  },
  section: {
    marginTop: 28,
  },
  sectionTitle: {
    fontSize: 23,
    lineHeight: 30,
    marginBottom: 12,
  },
  summary: {
    marginBottom: 12,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tag: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  infoCard: {
    marginTop: 28,
    paddingHorizontal: 18,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 16,
  },
  infoIcon: {
    width: 28,
    alignItems: 'center',
  },
  infoCopy: {
    flex: 1,
    gap: 2,
  },
  divider: {
    height: 1,
  },
  directionsButton: {
    marginTop: 20,
  },
  fullscreen: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
  },
  zoomViewport: {
    width: '100%',
    height: '100%',
  },
  fullscreenImage: {
    width: '100%',
    height: '100%',
  },
  closeButton: {
    position: 'absolute',
    top: 18,
    right: 18,
    zIndex: 1,
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
  },
  fullscreenCounter: {
    position: 'absolute',
    bottom: 24,
    alignSelf: 'center',
    borderRadius: 14,
    paddingHorizontal: 9,
    paddingVertical: 5,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
  },
});
