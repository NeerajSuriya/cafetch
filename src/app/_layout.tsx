import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useColorScheme } from 'react-native';

import AppTabs from '@/components/app-tabs';
import { Colors } from '@/constants/theme';
import { CatalogueProvider } from '@/hooks/use-catalogue';
import { CafeFiltersProvider } from '@/hooks/use-cafe-filters';
import { CafeLocationProvider } from '@/hooks/use-cafe-location';
import { FavoritesProvider } from '@/hooks/use-favorites';
import { CafeModerationProvider } from '@/hooks/use-cafe-moderation';

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const theme = colorScheme === 'dark' ? Colors.dark : Colors.light;
  const routerTheme = colorScheme === 'dark' ? DarkTheme : DefaultTheme;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider value={{ ...routerTheme, colors: { ...routerTheme.colors, background: theme.background } }}>
        <CafeLocationProvider>
          <CatalogueProvider>
            <FavoritesProvider>
              <CafeModerationProvider>
              <CafeFiltersProvider>
                <Stack screenOptions={{ headerShown: false }} />
                <AppTabs />
              </CafeFiltersProvider>
              </CafeModerationProvider>
            </FavoritesProvider>
          </CatalogueProvider>
        </CafeLocationProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
