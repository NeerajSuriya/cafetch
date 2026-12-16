import { SymbolView } from 'expo-symbols';
import { Alert, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import type { ComponentProps } from 'react';

import { FavoriteButton } from '@/components/favorite-button';
import { ThemedText } from '@/components/themed-text';
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsPlaceUrl,
  type CafeMapTarget,
} from '@/utils/google-maps';
import { useTheme } from '@/hooks/use-theme';

const icons = {
  arrow: { ios: 'arrow.right', android: 'arrow_forward', web: 'arrow_forward' },
  directions: { ios: 'location.fill', android: 'directions', web: 'directions' },
  map: { ios: 'map', android: 'map', web: 'map' },
} as const satisfies Record<string, ComponentProps<typeof SymbolView>['name']>;

type CafeLocationActionsProps = Omit<CafeMapTarget, 'name'> & {
  cafe: Pick<CafeMapTarget, 'name'> & { id: string };
  context: 'preview' | 'detail';
  onFullDetails?: () => void;
};

export function CafeLocationActions({ cafe, context, onFullDetails, ...target }: CafeLocationActionsProps) {
  const theme = useTheme();

  const openUrl = async (url: string, title: string) => {
    if (Platform.OS === 'web') {
      window.location.assign(url);
      return;
    }

    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert(`${title} unavailable`, 'Google Maps could not be opened. Try again in a moment.');
    }
  };

  return (
    <View style={[styles.actions, context === 'detail' && styles.detailActions]}>
      <View style={[styles.saveAction, { borderColor: theme.border }]}>
        <FavoriteButton cafe={cafe} style={styles.favoriteButton} />
        <ThemedText style={styles.label} type="small">
          Save
        </ThemedText>
      </View>
      <LocationAction
        icon={icons.map}
        label="Google Maps"
        onPress={() => void openUrl(buildGoogleMapsPlaceUrl({ ...target, name: cafe.name }), 'Google Maps')}
        theme={theme}
      />
      <LocationAction
        icon={icons.directions}
        label="Directions"
        onPress={() => void openUrl(buildGoogleMapsDirectionsUrl({ ...target, name: cafe.name }), 'Directions')}
        theme={theme}
      />
      {context === 'preview' && onFullDetails ? (
        <LocationAction icon={icons.arrow} label="Full details" onPress={onFullDetails} theme={theme} />
      ) : null}
    </View>
  );
}

type LocationActionProps = {
  icon: ComponentProps<typeof SymbolView>['name'];
  label: string;
  onPress: () => void;
  theme: ReturnType<typeof useTheme>;
};

function LocationAction({ icon, label, onPress, theme }: LocationActionProps) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.action, { borderColor: theme.border }, pressed && styles.pressed]}>
      <SymbolView name={icon} size={17} tintColor={theme.primary} />
      <ThemedText style={styles.label} type="small">
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  actions: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  detailActions: {
    marginTop: 16,
  },
  saveAction: {
    minHeight: 52,
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 4,
  },
  favoriteButton: {
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  action: {
    minHeight: 52,
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 4,
  },
  label: {
    flexShrink: 1,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.72,
  },
});
