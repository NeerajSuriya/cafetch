import { SymbolView } from 'expo-symbols';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useEffect, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import { CafeImage } from '@/components/cafe-image';
import { ThemedText } from '@/components/themed-text';

export type GalleryPhoto = {
  id?: string;
  imageUrl: string;
};

type PhotoGalleryModalProps = {
  visible: boolean;
  photos: GalleryPhoto[];
  initialIndex?: number;
  onClose: () => void;
  onIndexChange?: (index: number) => void;
};

export function PhotoGalleryModal({ initialIndex = 0, onClose, onIndexChange, photos, visible }: PhotoGalleryModalProps) {
  const { width: windowWidth } = useWindowDimensions();
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const safeInitialIndex = Math.min(Math.max(initialIndex, 0), Math.max(photos.length - 1, 0));
  const safeCurrentIndex = Math.min(currentIndex, Math.max(photos.length - 1, 0));

  useEffect(() => {
    if (visible) setCurrentIndex(safeInitialIndex);
  }, [safeInitialIndex, visible]);

  const updatePhotoIndex = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const nextIndex = windowWidth > 0 ? Math.round(event.nativeEvent.contentOffset.x / windowWidth) : 0;
    const safeIndex = Math.max(0, Math.min(nextIndex, photos.length - 1));
    setCurrentIndex(safeIndex);
    onIndexChange?.(safeIndex);
  };

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      presentationStyle="fullScreen"
      visible={visible && photos.length > 0}>
      <View style={styles.fullscreen}>
        <Pressable
          accessibilityLabel="Close photo viewer"
          accessibilityRole="button"
          onPress={onClose}
          style={styles.closeButton}>
          <CloseIcon />
        </Pressable>
        <FlatList
          data={photos}
          style={styles.gallery}
          contentContainerStyle={styles.galleryContent}
          horizontal
          pagingEnabled
          initialScrollIndex={safeInitialIndex}
          initialNumToRender={1}
          maxToRenderPerBatch={2}
          windowSize={3}
          keyExtractor={(photo, index) => `fullscreen-${photo.id ?? photo.imageUrl}-${index}`}
          showsHorizontalScrollIndicator={false}
          getItemLayout={(_data, index) => ({ length: windowWidth, offset: windowWidth * index, index })}
          onMomentumScrollEnd={updatePhotoIndex}
          renderItem={({ item, index }) => (
            <View style={{ width: windowWidth, height: '100%' }}>
              <ZoomablePhoto uri={item.imageUrl} isVisible={index === safeCurrentIndex} />
            </View>
          )}
        />
        <View pointerEvents="none" style={styles.counter}>
          <ThemedText style={styles.counterText} type="small">
            {safeCurrentIndex + 1} / {photos.length}
          </ThemedText>
        </View>
      </View>
    </Modal>
  );
}

function CloseIcon() {
  return <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={24} tintColor="#FFFFFF" />;
}

type ZoomablePhotoProps = {
  uri: string;
  isVisible: boolean;
};

function ZoomablePhoto(props: ZoomablePhotoProps) {
  if (Platform.OS === 'web') {
    return (
      <View style={styles.zoomViewport}>
        <CafeImage
          uri={props.uri}
          contentFit="contain"
          loading={props.isVisible ? 'eager' : 'lazy'}
          priority={props.isVisible ? 'high' : 'low'}
          style={styles.fullscreenImage}
        />
      </View>
    );
  }

  return <NativeZoomablePhoto {...props} />;
}

function NativeZoomablePhoto({ isVisible, uri }: ZoomablePhotoProps) {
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

const styles = StyleSheet.create({
  fullscreen: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
  },
  gallery: {
    flex: 1,
  },
  galleryContent: {
    height: '100%',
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
  counter: {
    position: 'absolute',
    bottom: 24,
    alignSelf: 'center',
    borderRadius: 14,
    paddingHorizontal: 9,
    paddingVertical: 5,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
  },
  counterText: {
    color: '#FFFFFF',
  },
});
