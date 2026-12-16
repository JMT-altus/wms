import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { missingConfig, WMS_BASE_URL } from '@/config';
import { AuthError } from '@/lib/auth-api';
import { useSession } from '@/lib/session';

/**
 * Login — the mobile version of the WMS web login (/login): the same fields, the
 * same messages and the same sign-in process (Firebase email and password, then
 * the WMS server's enrolment check). Password reset, Terms and Privacy open the
 * existing WMS web pages.
 */

const C = {
  page: '#0c0807',
  card: '#1C1614',
  border: 'rgba(255,255,255,0.09)',
  fieldBg: 'rgba(255,255,255,0.05)',
  fieldBorder: 'rgba(255,255,255,0.12)',
  focus: 'rgba(10,108,255,0.6)',
  blue: '#0A6CFF',
  text: '#ffffff',
  muted: 'rgba(255,255,255,0.55)',
  faint: 'rgba(255,255,255,0.35)',
  errorBg: 'rgba(10,108,255,0.12)',
  errorBorder: 'rgba(10,108,255,0.4)',
  errorText: '#BFDBFE',
};

export default function LoginScreen() {
  const { signIn } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const missing = missingConfig();

  async function onSubmit() {
    if (pending) return;
    setError(null);
    if (!email.trim() || !password) {
      setError('Enter your work email and password.');
      return;
    }
    setPending(true);
    try {
      await signIn(email, password);
      // Signed in: the root layout now shows the app instead of this screen.
    } catch (e) {
      setError(e instanceof AuthError ? e.message : "Email or password didn't match. Try again.");
    } finally {
      setPending(false);
    }
  }

  const openWeb = (path: string) => {
    if (WMS_BASE_URL) WebBrowser.openBrowserAsync(`${WMS_BASE_URL}${path}`);
  };

  return (
    <SafeAreaView style={styles.page}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Text style={styles.brand}>ALTUS · CORP</Text>

          <View style={styles.card}>
            <Image source={require('@/assets/images/jmt-logo-mark.png')} style={styles.logo} contentFit="contain" accessibilityLabel="JMT Drive Solutions" />
            <Text style={styles.title} accessibilityRole="header">
              Welcome back
            </Text>
            <Text style={styles.subtitle}>Sign in to your JMT workspace.</Text>

            {missing.length > 0 && (
              <View style={styles.notice} accessibilityRole="alert">
                <Text style={styles.noticeText}>App setup is incomplete: set {missing.join(' and ')} in .env.local, then reload.</Text>
              </View>
            )}

            <Field
              label="Work email"
              value={email}
              onChangeText={setEmail}
              placeholder="you@jmtdrives.com"
              keyboardType="email-address"
              autoComplete="email"
              textContentType="username"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
            />
            <Field
              ref={passwordRef}
              label="Password"
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
              secureTextEntry={!showPw}
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={onSubmit}
              trailing={
                <Pressable onPress={() => setShowPw((v) => !v)} hitSlop={10} accessibilityRole="button" accessibilityLabel={showPw ? 'Hide password' : 'Show password'}>
                  <Text style={styles.toggle}>{showPw ? 'Hide' : 'Show'}</Text>
                </Pressable>
              }
            />

            {error && (
              <View style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}

            <Pressable
              onPress={onSubmit}
              disabled={pending || missing.length > 0}
              accessibilityRole="button"
              accessibilityState={{ disabled: pending || missing.length > 0, busy: pending }}
              style={({ pressed }) => [styles.button, (pending || missing.length > 0) && styles.buttonDisabled, pressed && styles.buttonPressed]}>
              {pending && <ActivityIndicator color="#fff" />}
              <Text style={styles.buttonText}>{pending ? 'Signing you in…' : 'Sign in  →'}</Text>
            </Pressable>

            <Pressable onPress={() => openWeb('/forgot-password')} disabled={!WMS_BASE_URL} hitSlop={8} accessibilityRole="link" style={styles.center}>
              <Text style={styles.link}>Forgot password?</Text>
            </Pressable>

            <View style={styles.divider}>
              <View style={styles.rule} />
              <Text style={styles.dividerText}>JMT DRIVE SOLUTIONS</Text>
              <View style={styles.rule} />
            </View>

            <Text style={styles.legal}>
              By continuing you agree to our{' '}
              <Text style={styles.legalLink} onPress={() => openWeb('/terms')} accessibilityRole="link">
                Terms
              </Text>{' '}
              and{' '}
              <Text style={styles.legalLink} onPress={() => openWeb('/privacy')} accessibilityRole="link">
                Privacy Policy
              </Text>
              .
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type FieldProps = React.ComponentProps<typeof TextInput> & { label: string; trailing?: React.ReactNode; ref?: React.Ref<React.ComponentRef<typeof TextInput>> };

function Field({ label, trailing, ref, ...input }: FieldProps) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label.toUpperCase()}</Text>
      <View style={[styles.inputWrap, focused && styles.inputFocused]}>
        <TextInput
          ref={ref}
          {...input}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={C.faint}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={styles.input}
        />
        {trailing}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { flex: 1, backgroundColor: C.page },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 20, gap: 18 },
  brand: { color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '700', letterSpacing: 2.6, textAlign: 'center' },
  card: {
    width: '100%',
    maxWidth: 464,
    alignSelf: 'center',
    backgroundColor: C.card,
    borderColor: C.border,
    borderWidth: 1,
    borderRadius: 22,
    paddingHorizontal: 26,
    paddingVertical: 38,
    gap: 16,
  },
  logo: { width: 72, height: 54, alignSelf: 'center' },
  title: { color: C.text, fontSize: 30, fontWeight: '600', textAlign: 'center', letterSpacing: -0.5 },
  subtitle: { color: C.muted, fontSize: 14.5, textAlign: 'center', marginTop: -8, marginBottom: 6 },
  notice: { backgroundColor: 'rgba(245,158,11,0.12)', borderColor: 'rgba(245,158,11,0.45)', borderWidth: 1, borderRadius: 12, padding: 12 },
  noticeText: { color: '#FDE68A', fontSize: 13, lineHeight: 19 },
  field: { gap: 6 },
  label: { color: 'rgba(255,255,255,0.5)', fontSize: 11, fontWeight: '700', letterSpacing: 1.5 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.fieldBg,
    borderColor: C.fieldBorder,
    borderWidth: 1,
    borderRadius: 12,
    paddingRight: 14,
  },
  inputFocused: { borderColor: C.focus },
  input: { flex: 1, color: C.text, fontSize: 15.5, paddingHorizontal: 16, paddingVertical: 14, minHeight: 50 },
  toggle: { color: C.muted, fontSize: 13, fontWeight: '600' },
  error: { backgroundColor: C.errorBg, borderColor: C.errorBorder, borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12 },
  errorText: { color: C.errorText, fontSize: 13.5, lineHeight: 20 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: C.blue,
    borderRadius: 13,
    paddingVertical: 15,
    minHeight: 52,
  },
  buttonDisabled: { opacity: 0.7 },
  buttonPressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  center: { alignSelf: 'center', paddingVertical: 2 },
  link: { color: 'rgba(255,255,255,0.6)', fontSize: 13.5, textDecorationLine: 'underline' },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  rule: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.1)' },
  dividerText: { color: C.faint, fontSize: 11, letterSpacing: 2.2 },
  legal: { color: 'rgba(255,255,255,0.45)', fontSize: 12.5, lineHeight: 20, textAlign: 'center' },
  legalLink: { color: 'rgba(255,255,255,0.75)', textDecorationLine: 'underline' },
});
