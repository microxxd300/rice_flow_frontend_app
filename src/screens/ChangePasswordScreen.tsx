import React, { useState } from 'react';
import {
  View, Text, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, TouchableOpacity, Alert,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTranslation } from '@/i18n/useTranslation';
import { AuthHeader, AuthField, AuthErrorBanner, AuthSubmitButton } from '@/components/AuthParts';
import { authChangePassword } from '@/services/apiService';
import { useAuthStore } from '@/app/store/auth.store';
import { MIN_PASSWORD_LENGTH, firstError, resetFailureKey } from '@/utils/passwordReset';

type FieldErrors = { current?: string; password?: string; confirm?: string };

/**
 * An account the admin made signs in with the temporary password from its email, and must
 * choose its own before anything else opens (backend temp_password.py).
 */
export const ChangePasswordScreen: React.FC = () => {
  const tr = useTranslation();
  const passGate = useAuthStore(s => s.passGate);
  const logout = useAuthStore(s => s.logout);

  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const clear = (key: keyof FieldErrors) => {
    if (fieldErrors[key]) setFieldErrors((e) => ({ ...e, [key]: undefined }));
    if (error) setError(null);
  };

  const handleSave = async () => {
    if (loading) return;
    const found: FieldErrors = {};
    if (!current.trim()) found.current = tr.cpNeedCurrent;
    if (password.length < MIN_PASSWORD_LENGTH) found.password = tr.rpShortPw;
    if (confirm !== password) found.confirm = tr.rpMismatch;
    setFieldErrors(found);
    setError(null);
    if (Object.keys(found).length > 0) return;
    setLoading(true);
    try {
      const res = await authChangePassword({
        current_password: current.trim(), new_password: password, new_password2: confirm,
      });
      Alert.alert(tr.rpDoneTitle, tr.cpDoneMsg);
      // The server signed out every other session; these are the new tokens
      await passGate(res.data.user, res.data);
    } catch (err: any) {
      const data = err?.response?.data;
      const currentError = firstError(data?.current_password);
      const passwordError = firstError(data?.new_password);
      if (currentError || passwordError) setFieldErrors({ current: currentError, password: passwordError });
      else setError(tr[resetFailureKey(err)]);
    } finally {
      setLoading(false);
    }
  };

  const eye = (
    <TouchableOpacity onPress={() => setShowPw((v) => !v)} activeOpacity={0.7} style={s.eye}>
      <Ionicons name={showPw ? 'eye-off-outline' : 'eye-outline'} size={19} color="#6B7280" />
    </TouchableOpacity>
  );

  return (
    <View style={s.root}>
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" bounces={false}>
          <AuthHeader title={tr.cpTitle} sub={tr.cpSub} onBack={() => { void logout(); }} />
          <View style={s.form}>
            {error && <AuthErrorBanner message={error} />}
            <AuthField
              label={tr.cpCurrentLbl}
              icon="key-outline"
              value={current}
              onChangeText={(v) => { setCurrent(v); clear('current'); }}
              placeholder={tr.cpCurrentPh}
              autoCapitalize="none"
              secure={!showPw}
              editable={!loading}
              error={fieldErrors.current}
            />
            <AuthField
              label={tr.rpNewPwLbl}
              icon="lock-closed-outline"
              value={password}
              onChangeText={(v) => { setPassword(v); clear('password'); }}
              placeholder={tr.authPwRule}
              autoCapitalize="none"
              secure={!showPw}
              editable={!loading}
              error={fieldErrors.password}
              rightSlot={eye}
            />
            <AuthField
              label={tr.authPw2Lbl}
              icon="lock-closed-outline"
              value={confirm}
              onChangeText={(v) => { setConfirm(v); clear('confirm'); }}
              placeholder={tr.authPw2Ph}
              autoCapitalize="none"
              secure={!showPw}
              editable={!loading}
              error={fieldErrors.confirm}
            />
            <AuthSubmitButton label={tr.cpSave} loading={loading} onPress={handleSave} />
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
  root:   { flex: 1, backgroundColor: '#F1F2F1' },
  flex:   { flex: 1 },
  scroll: { flexGrow: 1, paddingBottom: 32 },
  form:   { paddingHorizontal: 16 },
  eye:    { padding: 6 },
  link:   { alignSelf: 'center', paddingVertical: 12, paddingHorizontal: 16, marginTop: 6 },
  logout: { fontSize: 14, color: '#6B7280', fontFamily: 'Inter_500Medium' },
});
