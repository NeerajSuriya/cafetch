import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

type CafePaginationProps = {
  page: number;
  totalPages: string;
  hasPrevious?: boolean;
  hasNext?: boolean;
  onPageChange: (page: number) => void;
};

export function CafePagination({ page, totalPages, hasPrevious, hasNext, onPageChange }: CafePaginationProps) {
  const theme = useTheme();
  const pages = Number(totalPages) || 0;
  if (pages <= 1) return null;

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !hasPrevious }}
        disabled={!hasPrevious}
        onPress={() => onPageChange(page - 1)}
        style={[styles.button, { borderColor: theme.border, backgroundColor: theme.surface }, !hasPrevious && styles.disabled]}>
        <ThemedText type="small">Previous</ThemedText>
      </Pressable>
      <ThemedText type="small" themeColor="textSecondary">Page {page} of {pages}</ThemedText>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !hasNext }}
        disabled={!hasNext}
        onPress={() => onPageChange(page + 1)}
        style={[styles.button, { borderColor: theme.border, backgroundColor: theme.surface }, !hasNext && styles.disabled]}>
        <ThemedText type="small">Next</ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginTop: 20, gap: 12 },
  button: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 13, paddingVertical: 9 },
  disabled: { opacity: 0.45 },
});
