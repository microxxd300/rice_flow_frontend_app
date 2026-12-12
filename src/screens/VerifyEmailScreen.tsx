import React, { useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, TouchableOpacity, Alert,
} from 'react-native';
import { useTranslation } from '@/i18n/useTranslation';
import { AuthHeader, AuthField, AuthErrorBanner, AuthSubmitButton } from '@/components/AuthParts';
import { authVerifyEmailConfirm, authVerifyEmailRequest } from '@/services/apiService';
import { useAuthStore } from '@/app/store/auth.store';
import { CODE_LENGTH, RESEND_WAIT_SECONDS, cleanCode, firstError, resetFailureKey } from '@/utils/passwordReset';

/**
 * A new sign-up confirms its email: the server emailed a 6-digit code when the account was
 * made, and opens nothing else until it comes back (backend email_verification.py).
 */
export const VerifyEmailScreen: React.FC = () => {
  const tr = useTranslation();
  const email = useAuthStore(s => s.user?.email ?? '');
  const passGate = useAuthStore(s => s.passGate);
  const logout = useAuthStore(s => s.logout);

  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | undefined>();
  // The sign-up just sent a code, so a new one waits a minute like on the server
  const [wait, setWait] = useState(RESEND_WAIT_SECONDS);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const handleConfirm = async () => {
    if (loading) return;
    setError(null);
    if (code.length !== CODE_LENGTH) { setCodeError(tr.rpBadCode); return; }
    setLoading(true);
    try {
      const res = await authVerifyEmailConfirm(code);
      Alert.alert(tr.veDoneTitle, tr.veDoneMsg);
      await passGate(res.data);
    } catch (err: any) {
      const fieldError = firstError(err?.response?.data?.code);
      if (fieldError) setCodeError(fieldError);
      else setError(tr[resetFailureKey(err)]);
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (wait > 0 || loading) return;
    setError(null);
    setWait(RESEND_WAIT_SECONDS);
    try {
      await authVerifyEmailRequest();
      setCode('');
    } catch (err: any) {
      setError(firstError(err?.response?.data?.detail) ?? tr[resetFailureKey(err)]);
    }
  };

  return (
    <View style={s.root}>
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" bounces={false}>
          <AuthHeader title={tr.veTitle} sub={tr.veSentTo.replace('{email}', email)} onBack={() => { void logout(); }} />
          <View style={s.form}>
            {error && <AuthErrorBanner message={error} />}
            <AuthField
              label={tr.rpCodeLbl}
              icon="keypad-outline"
              value={code}
              onChangeText={(v) => { setCode(cleanCode(v)); setCodeError(undefined); setError(null); }}
              placeholder="123456"
              keyboardType="number-pad"
              autoCapitalize="none"
              editable={!loading}
              error={codeError}
            />
            <AuthSubmitButton label={tr.veConfirm} loading={loading} onPress={handleConfirm} />
            <TouchableOpacity style={s.link} onPress={handleResend} disabled={wait > 0} activeOpacity={0.7}>
              <Text style={[s.linkText, wait > 0 && s.linkWaiting]}>
                {wait > 0 ? tr.rpResendIn.replace('{s}', String(wait)) : tr.rpResend}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.link} onPress={() => { void logout(); }} activeOpacity={0.7}>
              <Text style={s.logout}>{tr.gateLogout}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const s = StyleSheet.create({
  root:        { flex: 1, backgroundColor: '#F1F2F1' },
  flex:        { flex: 1 },
  scroll:      { flexGrow: 1, paddingBottom: 32 },
  form:        { paddingHorizontal: 16 },
  link:        { alignSelf: 'center', paddingVertical: 12, paddingHorizontal: 16, marginTop: 6 },
  linkText:    { fontSize: 14, color: '#111827', fontFamily: 'Inter_700Bold', textDecorationLine: 'underline' },
  linkWaiting: { color: '#6B7280', fontFamily: 'Inter_500Medium', textDecorationLine: 'none' },
  logout:      { fontSize: 14, color: '#6B7280', fontFamily: 'Inter_500Medium' },
});
