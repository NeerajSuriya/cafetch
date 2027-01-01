import { SymbolView } from 'expo-symbols';
import { useState, type ComponentProps } from 'react';
import { Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';

import type { ReportReason } from '@/api/client';
import { ThemedText } from '@/components/themed-text';
import { useCafeModeration } from '@/hooks/use-cafe-moderation';
import { useTheme } from '@/hooks/use-theme';

const icon = { ios: 'ellipsis', android: 'more_vert', web: 'more_vert' } as const satisfies ComponentProps<typeof SymbolView>['name'];
const reasons: [ReportReason, string][] = [
  ['not-suitable', 'Not a suitable café'],
  ['incorrect-cover', 'Incorrect cover photo'],
  ['incorrect-information', 'Incorrect information'],
  ['permanently-closed', 'Permanently closed'],
  ['other', 'Other'],
];

type Props = { cafeId: string; cafeName: string; style?: object; onHidden?: () => void };
type PendingAction = 'hide' | 'report' | null;

export function CafeActionsMenu({ cafeId, cafeName, onHidden, style }: Props) {
  const theme = useTheme();
  const moderation = useCafeModeration();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<PendingAction>(null);
  const [authMode, setAuthMode] = useState(false);
  const [createAccount, setCreateAccount] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const close = () => { setOpen(false); setPending(null); setAuthMode(false); setReason(null); setDetails(''); setMessage(''); };
  const requireAuth = (action: PendingAction) => {
    if (moderation.user) { setPending(action); if (action === 'report') setReason(null); return; }
    setPending(action); setAuthMode(true); setMessage('Sign in to personalize Discover and send reports.');
  };
  const finishAuth = async () => {
    setBusy(true); setMessage('');
    try { await moderation.signIn(username, password, createAccount); setAuthMode(false); if (pending === 'report') setReason(null); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to sign in.'); }
    finally { setBusy(false); }
  };
  const submitHide = async () => {
    setBusy(true); setMessage('');
    try { await moderation.hideCafe(cafeId); close(); onHidden?.(); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to hide this café.'); }
    finally { setBusy(false); }
  };
  const submitReport = async () => {
    if (!reason) { setMessage('Choose a reason first.'); return; }
    if (reason === 'other' && !details.trim()) { setMessage('Add a short note for “Other”.'); return; }
    setBusy(true); setMessage('');
    try { await moderation.reportCafe(cafeId, reason, details.trim() || undefined); setMessage('Report sent. Thank you.'); setReason(null); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to send report.'); }
    finally { setBusy(false); }
  };
  const title = authMode ? (createAccount ? 'Create account' : 'Sign in') : (reason || pending === 'report') ? 'Report listing' : pending === 'hide' ? 'Not interested' : 'Café options';

  return (
    <>
      <Pressable
        accessibilityLabel={`More options for ${cafeName}`}
        accessibilityRole="button"
        onPress={(event) => { event.stopPropagation(); setOpen(true); }}
        style={[styles.trigger, { backgroundColor: theme.surface, borderColor: theme.border }, style]}>
        <SymbolView name={icon} size={20} tintColor={theme.text} />
      </Pressable>
      <Modal animationType="fade" onRequestClose={close} transparent visible={open}>
        <View style={styles.modalRoot}>
          <Pressable accessibilityLabel="Close café options" onPress={close} style={styles.backdrop} />
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <ThemedText type="subtitle">{title}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.copy}>{cafeName}</ThemedText>
            {authMode ? (
              <View style={styles.form}>
                <TextInput autoCapitalize="none" autoCorrect={false} placeholder="Username" placeholderTextColor={theme.textSecondary} value={username} onChangeText={setUsername} style={[styles.input, { color: theme.text, borderColor: theme.border }]} />
                <TextInput secureTextEntry placeholder="Password (10+ characters)" placeholderTextColor={theme.textSecondary} value={password} onChangeText={setPassword} style={[styles.input, { color: theme.text, borderColor: theme.border }]} />
                <Pressable disabled={busy} onPress={() => void finishAuth()} style={[styles.primary, { backgroundColor: theme.primary }]}><ThemedText themeColor="textOnPrimary">{busy ? 'Working…' : createAccount ? 'Create account' : 'Sign in'}</ThemedText></Pressable>
                <Pressable onPress={() => setCreateAccount((value) => !value)}><ThemedText type="small" themeColor="accent">{createAccount ? 'Already have an account? Sign in' : 'New here? Create an account'}</ThemedText></Pressable>
              </View>
            ) : reason || pending === 'report' ? (
              <View style={styles.form}>
                {reasons.map(([value, label]) => <Pressable key={value} onPress={() => setReason(value)} style={[styles.option, { borderColor: reason === value ? theme.accent : theme.border, backgroundColor: reason === value ? theme.backgroundSelected : theme.surface }]}><ThemedText>{label}</ThemedText></Pressable>)}
                <TextInput multiline placeholder="Optional details" placeholderTextColor={theme.textSecondary} value={details} onChangeText={setDetails} style={[styles.input, styles.textarea, { color: theme.text, borderColor: theme.border }]} />
                <Pressable disabled={busy} onPress={() => void submitReport()} style={[styles.primary, { backgroundColor: theme.primary }]}><ThemedText themeColor="textOnPrimary">{busy ? 'Sending…' : 'Send report'}</ThemedText></Pressable>
              </View>
            ) : pending === 'hide' ? (
              <View style={styles.form}><ThemedText type="small" themeColor="textSecondary">Remove this café from your personal Discover feed. It will not affect your saved cafés or anyone else’s feed.</ThemedText><Pressable disabled={busy} onPress={() => void submitHide()} style={[styles.primary, { backgroundColor: theme.primary }]}><ThemedText themeColor="textOnPrimary">{busy ? 'Hiding…' : 'Not interested'}</ThemedText></Pressable><Pressable onPress={close}><ThemedText type="small" themeColor="accent">Cancel</ThemedText></Pressable></View>
            ) : (
              <View style={styles.form}><Pressable onPress={() => requireAuth('hide')} style={styles.action}><ThemedText>Not interested</ThemedText><ThemedText type="small" themeColor="textSecondary">Hide from your Discover feed</ThemedText></Pressable><Pressable onPress={() => requireAuth('report')} style={styles.action}><ThemedText>Report listing</ThemedText><ThemedText type="small" themeColor="textSecondary">Tell us what needs attention</ThemedText></Pressable></View>
            )}
            {message ? <ThemedText type="small" themeColor="textSecondary" style={styles.message}>{message}</ThemedText> : null}
            <Pressable onPress={close} style={styles.close}><ThemedText type="small" themeColor="accent">Close</ThemedText></Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: { width: 38, height: 38, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(20, 14, 10, 0.45)' },
  card: { borderWidth: 1, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, gap: 10 },
  copy: { marginBottom: 4 },
  form: { gap: 10, marginTop: 8 },
  input: { minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 15 },
  textarea: { minHeight: 80, paddingTop: 12, textAlignVertical: 'top' },
  primary: { minHeight: 46, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  option: { borderWidth: 1, borderRadius: 10, padding: 12 },
  action: { borderBottomWidth: 1, borderBottomColor: '#e5d9cc', paddingVertical: 10, gap: 2 },
  message: { marginTop: 6 },
  close: { alignSelf: 'flex-end', paddingTop: 6 },
});
