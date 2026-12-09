import { Image, type ImageProps } from 'expo-image';
import { useEffect, useState } from 'react';

const placeholder = require('../../assets/images/cafe-placeholder.svg') as number;

type CafeImageProps = Omit<ImageProps, 'source'> & {
  uri?: string | null;
};

export function CafeImage({ uri, ...props }: CafeImageProps) {
  const remoteUri = isRemotePhotoUrl(uri) ? uri : null;
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const source = remoteUri && failedUri !== remoteUri ? { uri: remoteUri } : placeholder;

  useEffect(() => {
    setFailedUri(null);
  }, [remoteUri]);

  return (
    <Image
      {...props}
      source={source}
      placeholder={placeholder}
      cachePolicy={props.cachePolicy ?? 'memory-disk'}
      loading={props.loading ?? 'lazy'}
      onError={() => {
        if (remoteUri) {
          setFailedUri(remoteUri);
        }
      }}
    />
  );
}

export function isRemotePhotoUrl(uri: string | null | undefined): uri is string {
  return /^https?:\/\//i.test(uri ?? '');
}
