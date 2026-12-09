import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState, type ComponentProps } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { CafeCard } from '@/components/cafe-card';
import { CafeFilterSheet } from '@/components/cafe-filter-sheet';
import { CafeSearchBar } from '@/components/cafe-search-bar';
import { ThemedText } from '@/components/themed-text';
import { ScreenContainer } from '@/components/ui/screen-container';
import { Surface } from '@/components/ui/surface';
import { api } from '@/api/client';
import {
  countActiveDiscoverFilters,
  filterDiscoverCafes,
  getAvailableAreas,
  getAvailableEditorialTags,
  toDiscoverCafe,
  type DiscoverCafe,
} from '@/features/discover/cafe-view-model';
import { useCafeFilters } from '@/hooks/use-cafe-filters';
import { useTheme } from '@/hooks/use-theme';

const icons = {
  arrow: { ios: 'arrow.up.right', android: 'north_east', web: 'north_east' },
  cozy: { ios: 'sparkles', android: 'weekend', web: 'weekend' },
  work: { ios: 'laptopcomputer', android: 'laptop_mac', web: 'laptop_mac' },
  aesthetic: { ios: 'camera.macro', android: 'photo_camera', web: 'photo_camera' },
  outdoor: { ios: 'sun.max.fill', android: 'wb_sunny', web: 'wb_sunny' },
  date: { ios: 'heart.fill', android: 'favorite', web: 'favorite' },
} as const satisfies Record<string, ComponentProps<typeof SymbolView>['name']>;

const quickFilters = ['Rating', 'Budget', 'Parking'];
const moodIcons = {
  cozy: icons.cozy,
  'work-friendly': icons.work,
  aesthetic: icons.aesthetic,
  outdoor: icons.outdoor,
  'date-spot': icons.date,
} as const;

export default function ExploreScreen() {
  const theme = useTheme();
  const { filters, setFilters } = useCafeFilters();
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [cafes, setCafes] = useState<DiscoverCafe[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const activeFilterCount = countActiveDiscoverFilters(filters);
  const filteredCafes = filterDiscoverCafes(cafes, filters);
  const availableAreas = getAvailableAreas(cafes);
  const availableMoods = getAvailableEditorialTags(cafes);
  const loadCafes = useCallback(async () => {
    setIsLoading(true);
    setHasError(false);

    try {
      const response = await api.listCafes();
      setCafes(response.data.map(toDiscoverCafe));
    } catch {
      setHasError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCafes();
  }, [loadCafes]);

  return (
    <ScreenContainer>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <ThemedText type="small" themeColor="accent" style={styles.eyebrow}>
            CAFETCH  /  CHENNAI
          </ThemedText>
          <ThemedText type="title" style={styles.heading}>
            Find your coffee spot.
          </ThemedText>
          <ThemedText type="default" themeColor="textSecondary" style={styles.subtitle}>
            Discover cafés worth exploring.
          </ThemedText>
        </View>

        <CafeSearchBar mode="launcher" onPress={() => router.push('/search')} />

        <View style={styles.filterHeading}>
          <ThemedText type="small" themeColor="textSecondary">
            FILTER CAFÉS
          </ThemedText>
          <Pressable
            accessibilityRole="button"
            onPress={() => setFilterSheetVisible(true)}
            style={styles.activeFilterButton}>
            <ThemedText type="small" themeColor="accent">
              {activeFilterCount} active
            </ThemedText>
          </Pressable>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterList}>
          <Pressable
            accessibilityLabel={`Open filters, ${activeFilterCount} active`}
            accessibilityRole="button"
            onPress={() => setFilterSheetVisible(true)}
            style={[
              styles.filterChip,
              { backgroundColor: theme.backgroundSelected, borderColor: theme.accent },
            ]}>
            <ThemedText type="small">Filters · {activeFilterCount}</ThemedText>
          </Pressable>
          {quickFilters.map((filter) => {
            const selected =
              (filter === 'Rating' && filters.minRating !== null) ||
              (filter === 'Budget' && filters.maxPriceLevel !== null) ||
              (filter === 'Parking' && filters.parkingOnly);
            const value =
              filter === 'Rating' && filters.minRating !== null
                ? ` ${filters.minRating.toFixed(1)}+`
                : filter === 'Budget' && filters.maxPriceLevel !== null
                  ? ` ${'₹'.repeat(filters.maxPriceLevel)} max`
                  : '';

            return (
              <Pressable
                key={filter}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setFilterSheetVisible(true)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: selected ? theme.backgroundSelected : theme.surface,
                    borderColor: selected ? theme.accent : theme.border,
                  },
                ]}>
                <ThemedText type="small" themeColor={selected ? 'text' : 'textSecondary'}>
                  {filter}{value}
                </ThemedText>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.section}>
          <ThemedText type="subtitle" style={styles.sectionTitle}>
            Popular Areas
          </ThemedText>
          {availableAreas.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalList}>
              {availableAreas.map((area, index) => (
                <Pressable
                  key={area}
                  accessibilityLabel={`Search cafés in ${area}`}
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/search', params: { area } })}
                  style={({ pressed }) => pressed && styles.pressed}>
                  <Surface style={styles.areaCard}>
                    <View style={styles.cardTopline}>
                      <ThemedText type="small" themeColor="accent" style={styles.cardEyebrow}>
                        {String(index + 1).padStart(2, '0')}  /  CHENNAI
                      </ThemedText>
                      <SymbolView name={icons.arrow} size={16} tintColor={theme.textSecondary} />
                    </View>
                    <ThemedText type="subtitle" style={styles.areaName}>
                      {area}
                    </ThemedText>
                  </Surface>
                </Pressable>
              ))}
            </ScrollView>
          ) : (
            <Surface style={styles.dataEmpty}>
              <ThemedText type="subtitle">{hasError ? 'Areas unavailable' : 'No areas available yet'}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {hasError ? 'Retry the café catalogue to load areas.' : 'Published cafés will appear here when available.'}
              </ThemedText>
            </Surface>
          )}
        </View>

        <View style={styles.section}>
          <ThemedText type="subtitle" style={styles.sectionTitle}>
            Cafés to Explore
          </ThemedText>
          {isLoading ? (
            <View style={[styles.noCafes, { borderColor: theme.border }]}>
              <ThemedText type="subtitle" style={styles.noCafesTitle}>
                Loading cafés…
              </ThemedText>
            </View>
          ) : hasError ? (
            <View style={[styles.noCafes, { borderColor: theme.border }]}>
              <ThemedText type="subtitle" style={styles.noCafesTitle}>
                Couldn’t load cafés
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Check your connection and try again.
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                onPress={() => void loadCafes()}
                style={[styles.retryButton, { backgroundColor: theme.primary }]}>
                <ThemedText type="small" themeColor="textOnPrimary">
                  Retry
                </ThemedText>
              </Pressable>
            </View>
          ) : filteredCafes.length > 0 ? (
            <View style={styles.cafeList}>
              {filteredCafes.map((cafe) => (
                <CafeCard key={cafe.id} cafe={cafe} />
              ))}
            </View>
          ) : (
            <View style={[styles.noCafes, { borderColor: theme.border }]}>
              <ThemedText type="subtitle" style={styles.noCafesTitle}>
                No cafés match
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Try adjusting or clearing your filters.
              </ThemedText>
            </View>
          )}
        </View>

        <View style={styles.section}>
          <ThemedText type="subtitle" style={styles.sectionTitle}>
            Explore by Mood
          </ThemedText>
          {availableMoods.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalList}>
              {availableMoods.map((mood) => {
                const selected = filters.aestheticTags.includes(mood.slug);
                const icon = moodIcons[mood.slug as keyof typeof moodIcons] ?? icons.cozy;

                return (
                  <Pressable
                    key={mood.slug}
                    accessibilityLabel={`Filter cafés tagged ${mood.label}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() =>
                      setFilters((current) => ({
                        ...current,
                        aestheticTags: selected ? [] : [mood.slug],
                      }))
                    }
                    style={({ pressed }) => pressed && styles.pressed}>
                    <Surface style={styles.collectionCard}>
                      <View style={[styles.collectionIcon, { backgroundColor: theme.backgroundSelected }]}>
                        <SymbolView name={icon} size={22} tintColor={theme.accent} />
                      </View>
                      <ThemedText type="subtitle" style={styles.collectionTitle}>
                        {mood.label}
                      </ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        Editorial collection
                      </ThemedText>
                    </Surface>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : (
            <Surface style={styles.dataEmpty}>
              <ThemedText type="subtitle">Mood collections unavailable</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Editorial tags will appear here when they are available for published cafés.
              </ThemedText>
            </Surface>
          )}
        </View>

        <View style={styles.scrollEnd} />
      </ScrollView>
      <CafeFilterSheet
        visible={filterSheetVisible}
        filters={filters}
        setFilters={setFilters}
        activeFilterCount={activeFilterCount}
        resultCount={filteredCafes.length}
        onClose={() => setFilterSheetVisible(false)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 24,
  },
  header: {
    marginBottom: 22,
  },
  eyebrow: {
    letterSpacing: 1.5,
    marginBottom: 10,
  },
  heading: {
    fontSize: 34,
    lineHeight: 40,
    maxWidth: 360,
  },
  subtitle: {
    marginTop: 8,
  },
  filterHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
  },
  activeFilterButton: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  filterList: {
    gap: 8,
    paddingTop: 6,
    paddingBottom: 2,
  },
  filterChip: {
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  section: {
    marginTop: 30,
  },
  sectionTitle: {
    fontSize: 23,
    lineHeight: 30,
    marginBottom: 14,
  },
  horizontalList: {
    gap: 12,
    paddingRight: 24,
  },
  pressed: {
    opacity: 0.78,
  },
  dataEmpty: {
    gap: 6,
    padding: 20,
  },
  areaCard: {
    width: 164,
    minHeight: 122,
    padding: 16,
    justifyContent: 'space-between',
  },
  cardTopline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardEyebrow: {
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1,
  },
  areaName: {
    fontSize: 19,
    lineHeight: 25,
  },
  cafeList: {
    gap: 14,
  },
  noCafes: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 24,
    gap: 6,
    alignItems: 'center',
  },
  noCafesTitle: {
    fontSize: 20,
    lineHeight: 26,
  },
  retryButton: {
    borderRadius: 16,
    marginTop: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  collectionCard: {
    width: 190,
    minHeight: 156,
    padding: 16,
    justifyContent: 'space-between',
  },
  collectionIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  collectionTitle: {
    fontSize: 19,
    lineHeight: 25,
  },
  scrollEnd: {
    height: 8,
  },
});
