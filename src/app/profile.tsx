import { Link } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { api, type CafeBranch } from '@/api/client';
import { CafeImage } from '@/components/cafe-image';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { ScreenContainer } from '@/components/ui/screen-container';
import { Surface } from '@/components/ui/surface';
import { Spacing } from '@/constants/theme';
import { useCafeModeration } from '@/hooks/use-cafe-moderation';
import { useTheme } from '@/hooks/use-theme';

const icons = {
  profile: { ios: 'person.crop.circle.fill', android: 'account_circle', web: 'account_circle' },
  lock: { ios: 'lock.fill', android: 'lock', web: 'lock' },
  retry: { ios: 'arrow.clockwise', android: 'refresh', web: 'refresh' },
} as const satisfies Record<string, ComponentProps<typeof SymbolView>['name']>;

type AuthMode = 'sign-in' | 'register';

type Notice = {
  kind: 'error' | 'success';
  message: string;
};

function displayName(cafe: CafeBranch) {
  return cafe.branchName ? `${cafe.cafe.name} · ${cafe.branchName}` : cafe.cafe.name;
}

function LoadingState({ label }: { label: string }) {
  const theme = useTheme();
  return (
    <View style={styles.state} accessibilityLabel={label}>
      <ActivityIndicator color={theme.primary} />
      <ThemedText type="small" themeColor="textSecondary">{label}</ThemedText>
    </View>
  );
}

export default function ProfileScreen() {
  const theme = useTheme();
  const {
    user,
    authStatus,
    hiddenIds,
    hiddenLoading,
    hiddenError,
    signIn,
    signOut,
    refreshHiddenCafes,
    unhideCafe,
  } = useCafeModeration();
  const [mode, setMode] = useState<AuthMode>('sign-in');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busyAction, setBusyAction] = useState<'auth' | 'sign-out' | null>(null);
  const [hiddenCafes, setHiddenCafes] = useState<CafeBranch[]>([]);
  const [hiddenCafesLoading, setHiddenCafesLoading] = useState(false);
  const [hiddenCafesError, setHiddenCafesError] = useState<string | null>(null);
  const [hiddenActionId, setHiddenActionId] = useState<string | null>(null);
  const [hiddenActionNotice, setHiddenActionNotice] = useState<Notice | null>(null);
  const hiddenKey = useMemo(() => hiddenIds.join(','), [hiddenIds]);

  useEffect(() => {
    let active = true;
    if (authStatus !== 'signed-in' || hiddenIds.length === 0) {
      setHiddenCafes([]);
      setHiddenCafesError(null);
      setHiddenCafesLoading(false);
      return () => {
        active = false;
      };
    }

    setHiddenCafesLoading(true);
    setHiddenCafesError(null);
    void api.listCafes({ ids: hiddenKey, pageSize: 100 })
      .then(({ data }) => {
        if (active) setHiddenCafes(data);
      })
      .catch((error: unknown) => {
        if (active) setHiddenCafesError(error instanceof Error ? error.message : 'Unable to load hidden cafés.');
      })
      .finally(() => {
        if (active) setHiddenCafesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authStatus, hiddenIds.length, hiddenKey]);

  const submitAuth = async () => {
    const normalizedUsername = username.trim();
    if (normalizedUsername.length < 3 || password.length < 8) {
      setNotice({ kind: 'error', message: 'Use a username of at least 3 characters and a password of at least 8 characters.' });
      return;
    }

    setBusyAction('auth');
    setNotice(null);
    try {
      await signIn(normalizedUsername, password, mode === 'register');
      setPassword('');
      setNotice({
        kind: 'success',
        message: mode === 'register' ? 'Your Cafetch account is ready.' : 'You are signed in to Cafetch.',
      });
    } catch (error) {
      setNotice({ kind: 'error', message: error instanceof Error ? error.message : 'Unable to sign in right now.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSignOut = async () => {
    setBusyAction('sign-out');
    setNotice(null);
    try {
      await signOut();
      setNotice({ kind: 'success', message: 'You are signed out. Your saved cafés remain on this device.' });
    } catch (error) {
      setNotice({ kind: 'error', message: error instanceof Error ? error.message : 'Unable to sign out right now.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRetryHidden = () => {
    setHiddenCafesError(null);
    setHiddenActionNotice(null);
    void refreshHiddenCafes().catch(() => undefined);
  };

  const handleUnhide = async (id: string) => {
    setHiddenActionId(id);
    setHiddenActionNotice(null);
    try {
      await unhideCafe(id);
      setHiddenActionNotice({ kind: 'success', message: 'The café is visible in your Discover feed again.' });
    } catch (error) {
      setHiddenActionNotice({ kind: 'error', message: error instanceof Error ? error.message : 'Unable to restore this café right now.' });
    } finally {
      setHiddenActionId(null);
    }
  };

  if (authStatus === 'loading') {
    return (
      <ScreenContainer contentStyle={styles.centeredContent}>
        <LoadingState label="Loading your profile…" />
      </ScreenContainer>
    );
  }

  if (!user) {
    return (
      <ScreenContainer>
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <View style={styles.eyebrow}>
            <SymbolView name={icons.profile} size={18} tintColor={theme.secondary} />
            <ThemedText type="small" themeColor="secondary" style={styles.eyebrowText}>CAFETCH PROFILE</ThemedText>
          </View>
          <ThemedText type="title">A place for your cafés.</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.lede}>
            Browse freely and keep saving cafés without an account. Sign in when you want to manage your personal preferences across sessions.
          </ThemedText>

          <Surface style={styles.authCard}>
            <View style={styles.authHeader}>
              <View style={[styles.iconCircle, { backgroundColor: theme.backgroundSelected }]}>
                <SymbolView name={icons.lock} size={20} tintColor={theme.primary} />
              </View>
              <View style={styles.flexContent}>
                <ThemedText type="subtitle">{mode === 'sign-in' ? 'Welcome back' : 'Create your account'}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {mode === 'sign-in' ? 'Sign in to manage hidden cafés and reports.' : 'It only takes a moment to get started.'}
                </ThemedText>
              </View>
            </View>

            <View style={[styles.modeSwitch, { backgroundColor: theme.background }]}>
              {(['sign-in', 'register'] as const).map((option) => {
                const selected = mode === option;
                return (
                  <Pressable
                    key={option}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      setMode(option);
                      setNotice(null);
                    }}
                    style={[styles.modeButton, selected && { backgroundColor: theme.primary }]}>
                    <ThemedText themeColor={selected ? 'textOnPrimary' : 'textSecondary'} style={styles.modeLabel}>
                      {option === 'sign-in' ? 'Sign in' : 'Register'}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              editable={busyAction === null}
              onChangeText={setUsername}
              placeholder="Username"
              placeholderTextColor={theme.textSecondary}
              style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
              textContentType="username"
              value={username}
            />
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              editable={busyAction === null}
              onChangeText={setPassword}
              placeholder="Password"
              placeholderTextColor={theme.textSecondary}
              secureTextEntry
              style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
              textContentType={mode === 'register' ? 'newPassword' : 'password'}
              value={password}
            />

            {notice ? (
              <ThemedText themeColor={notice.kind === 'error' ? 'secondary' : 'primary'} style={styles.notice}>
                {notice.message}
              </ThemedText>
            ) : null}
            <Button
              disabled={busyAction !== null}
              label={busyAction === 'auth' ? (mode === 'sign-in' ? 'Signing in…' : 'Creating account…') : mode === 'sign-in' ? 'Sign in' : 'Create account'}
              onPress={() => void submitAuth()}
            />
          </Surface>
        </ScrollView>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.eyebrow}>
          <SymbolView name={icons.profile} size={18} tintColor={theme.secondary} />
          <ThemedText type="small" themeColor="secondary" style={styles.eyebrowText}>YOUR PROFILE</ThemedText>
        </View>
        <ThemedText type="title">Hello, {user.username}.</ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.lede}>
          Your saved cafés stay available whether you are signed in or not.
        </ThemedText>

        <Surface style={styles.accountCard}>
          <View style={styles.accountIdentity}>
            <View style={[styles.avatar, { backgroundColor: theme.primary }]}>
              <ThemedText type="subtitle" themeColor="textOnPrimary">{user.username.charAt(0).toUpperCase()}</ThemedText>
            </View>
            <View style={styles.flexContent}>
              <ThemedText type="subtitle">{user.username}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">Signed in to Cafetch</ThemedText>
            </View>
          </View>
          {notice ? <ThemedText themeColor={notice.kind === 'error' ? 'secondary' : 'primary'} style={styles.notice}>{notice.message}</ThemedText> : null}
          <Button disabled={busyAction !== null} label={busyAction === 'sign-out' ? 'Signing out…' : 'Sign out'} onPress={() => void handleSignOut()} variant="secondary" />
        </Surface>

        <View style={styles.sectionHeader}>
          <ThemedText type="subtitle">Personally hidden cafés</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.sectionCopy}>
            These are hidden only for you. You can restore any of them at any time.
          </ThemedText>
        </View>

        {hiddenLoading || hiddenCafesLoading ? <LoadingState label="Loading hidden cafés…" /> : null}
        {hiddenError || hiddenCafesError ? (
          <Surface style={styles.messageCard}>
            <ThemedText themeColor="secondary">{hiddenError ?? hiddenCafesError}</ThemedText>
            <Pressable accessibilityRole="button" onPress={handleRetryHidden} style={styles.retryButton}>
              <SymbolView name={icons.retry} size={17} tintColor={theme.primary} />
              <ThemedText type="link">Try again</ThemedText>
            </Pressable>
          </Surface>
        ) : null}
        {hiddenActionNotice ? (
          <Surface style={styles.messageCard}>
            <ThemedText themeColor={hiddenActionNotice.kind === 'error' ? 'secondary' : 'primary'}>
              {hiddenActionNotice.message}
            </ThemedText>
          </Surface>
        ) : null}
        {!hiddenLoading && !hiddenCafesLoading && !hiddenError && !hiddenCafesError && hiddenIds.length === 0 ? (
          <Surface style={styles.messageCard}>
            <ThemedText type="subtitle">Nothing hidden</ThemedText>
            <ThemedText themeColor="textSecondary">Use a café’s menu to hide it from your Discover feed.</ThemedText>
          </Surface>
        ) : null}
        {!hiddenLoading && !hiddenCafesLoading && !hiddenError && !hiddenCafesError && hiddenIds.length > 0 && hiddenCafes.length === 0 ? (
          <Surface style={styles.messageCard}>
            <ThemedText type="subtitle">No listing details available</ThemedText>
            <ThemedText themeColor="textSecondary">These hidden cafés may no longer be public, but your preference is still saved.</ThemedText>
          </Surface>
        ) : null}
        {hiddenCafes.map((cafe) => (
          <Surface key={cafe.id} style={styles.hiddenRow}>
            <Link href={`/cafe/${cafe.id}`} asChild>
              <Pressable style={styles.hiddenLink}>
                <CafeImage contentFit="cover" uri={cafe.primaryPhoto?.thumbnailUrl ?? cafe.primaryPhoto?.imageUrl} style={styles.thumbnail} />
                <View style={styles.flexContent}>
                  <ThemedText type="link" numberOfLines={2}>{displayName(cafe)}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>{cafe.area ?? cafe.city}</ThemedText>
                </View>
              </Pressable>
            </Link>
            <Pressable
              accessibilityLabel={`Show ${displayName(cafe)} again`}
              accessibilityRole="button"
              disabled={hiddenActionId !== null}
              onPress={() => void handleUnhide(cafe.id)}
              style={({ pressed }) => [styles.unhideButton, { borderColor: theme.border }, pressed && styles.pressed]}>
              <ThemedText type="small" themeColor="primary">
                {hiddenActionId === cafe.id ? 'Restoring…' : 'Show again'}
              </ThemedText>
            </Pressable>
          </Surface>
        ))}
        <View style={styles.bottomSpace} />
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  centeredContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    gap: Spacing.four,
    paddingBottom: Spacing.six,
  },
  eyebrow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  eyebrowText: {
    letterSpacing: 1.2,
  },
  lede: {
    maxWidth: 620,
  },
  authCard: {
    gap: Spacing.three,
    marginTop: Spacing.two,
    padding: Spacing.four,
  },
  authHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.three,
  },
  iconCircle: {
    alignItems: 'center',
    borderRadius: 24,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  flexContent: {
    flex: 1,
    minWidth: 0,
  },
  modeSwitch: {
    flexDirection: 'row',
    gap: Spacing.one,
    padding: Spacing.one,
    borderRadius: 12,
  },
  modeButton: {
    alignItems: 'center',
    borderRadius: 9,
    flex: 1,
    minHeight: 40,
    justifyContent: 'center',
  },
  modeLabel: {
    fontWeight: '600',
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    fontSize: 16,
    minHeight: 50,
    paddingHorizontal: Spacing.three,
  },
  notice: {
    marginTop: -Spacing.one,
  },
  accountCard: {
    gap: Spacing.three,
    marginTop: Spacing.two,
    padding: Spacing.four,
  },
  accountIdentity: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.three,
  },
  avatar: {
    alignItems: 'center',
    borderRadius: 28,
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  sectionHeader: {
    gap: Spacing.one,
    marginTop: Spacing.two,
  },
  sectionCopy: {
    maxWidth: 620,
  },
  state: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.four,
  },
  messageCard: {
    gap: Spacing.two,
    padding: Spacing.four,
  },
  retryButton: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  hiddenRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.three,
    padding: Spacing.two,
  },
  hiddenLink: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: Spacing.three,
    minWidth: 0,
    padding: Spacing.two,
  },
  thumbnail: {
    borderRadius: 12,
    height: 64,
    width: 64,
  },
  unhideButton: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
  },
  pressed: {
    opacity: 0.7,
  },
  bottomSpace: {
    height: 48,
  },
});
