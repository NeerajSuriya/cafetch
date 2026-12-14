import { Image, type ImageProps } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

const placeholder = require('../../assets/images/cafe-placeholder.svg') as number;

type CafeImageProps = Omit<ImageProps, 'source'> & {
  uri?: string | null;
};

type CafeImageSkeletonProps = {
  style?: StyleProp<ViewStyle>;
};

export function CafeImage({ uri, style, onError, onLoad, onLoadEnd, onLoadStart, ...props }: CafeImageProps) {
  const remoteUri = isRemotePhotoUrl(uri) ? uri : null;
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(Boolean(remoteUri));
  const source = remoteUri && failedUri !== remoteUri ? { uri: remoteUri } : placeholder;

  useEffect(() => {
    setFailedUri(null);
    setIsLoading(Boolean(remoteUri));
  }, [remoteUri]);

  return (
    <View style={[styles.imageContainer, style as StyleProp<ViewStyle>]}>
      <Image
        {...props}
        source={source}
        style={StyleSheet.absoluteFill}
        placeholder={placeholder}
        placeholderContentFit={props.contentFit}
        cachePolicy={props.cachePolicy ?? 'memory-disk'}
        loading={props.loading ?? 'lazy'}
        onLoadStart={() => {
          setIsLoading(true);
          onLoadStart?.();
        }}
        onLoad={(event) => {
          setIsLoading(false);
          onLoad?.(event);
        }}
        onLoadEnd={() => {
          setIsLoading(false);
          onLoadEnd?.();
        }}
        onError={(event) => {
          setIsLoading(false);
          if (remoteUri) {
            setFailedUri(remoteUri);
          }
          onError?.(event);
        }}
      />
      {isLoading ? <CafeImageSkeleton style={StyleSheet.absoluteFill} /> : null}
    </View>
  );
}

export function CafeImageSkeleton({ style }: CafeImageSkeletonProps) {
  const theme = useTheme();

  return (
    <View
      pointerEvents="none"
      style={[styles.skeleton, style, { backgroundColor: theme.backgroundSelected }]}>
      <View style={[styles.skeletonLine, { backgroundColor: theme.surface }]} />
      <View style={[styles.skeletonLine, styles.skeletonLineShort, { backgroundColor: theme.surface }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  imageContainer: {
    overflow: 'hidden',
  },
  skeleton: {
    justifyContent: 'flex-end',
    gap: 8,
    padding: 16,
  },
  skeletonLine: {
    width: '48%',
    height: 10,
    borderRadius: 5,
  },
  skeletonLineShort: {
    width: '28%',
  },
});

export function isRemotePhotoUrl(uri: string | null | undefined): uri is string {
  return /^https?:\/\//i.test(uri ?? '');
}
