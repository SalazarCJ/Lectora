import { Cloud, CloudOff, LogOut, RefreshCw } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/components/screen-header';
import { supabase } from '@/lib/supabase';

import { syncNow, useSyncStatus } from './sync-engine.ts';

/** Cuenta y sincronización: iniciar sesión / crear cuenta, estado y "Sincronizar ahora". */
export function AccountScreen() {
  const status = useSyncStatus();

  return (
    <SafeAreaView className="flex-1 bg-paper dark:bg-paper-dark" edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader title="Cuenta y nube" />
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerClassName="gap-6 px-5 pb-10 pt-4" keyboardShouldPersistTaps="handled">
          {status.phase === 'disabled' ? (
            <Info
              icon={<CloudOff size={22} color="#6B6862" />}
              title="Sincronización no configurada"
              text="Añade EXPO_PUBLIC_SUPABASE_URL y EXPO_PUBLIC_SUPABASE_ANON_KEY a .env.local y reinicia el servidor de desarrollo. La app funciona igual sin nube."
            />
          ) : status.phase === 'signedOut' ? (
            <SignInForm />
          ) : (
            <SignedIn />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function SignInForm() {
  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  async function submit() {
    if (!supabase) return;
    const e = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(e)) return setMessage({ kind: 'error', text: 'Escribe un correo válido.' });
    if (password.length < 6) return setMessage({ kind: 'error', text: 'La contraseña necesita al menos 6 caracteres.' });
    setBusy(true);
    setMessage(null);
    try {
      if (mode === 'signIn') {
        const { error } = await supabase.auth.signInWithPassword({ email: e, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email: e, password });
        if (error) throw error;
        if (!data.session) {
          setMode('signIn');
          setMessage({
            kind: 'info',
            text: `Te enviamos un correo a ${e}. Abre el enlace para confirmar la cuenta y luego inicia sesión aquí.`,
          });
        }
      }
    } catch (err) {
      setMessage({ kind: 'error', text: authError(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <View className="gap-5">
      <Info
        icon={<Cloud size={22} color="#B4532A" />}
        title="Sincroniza tus libros"
        text="Con una cuenta, tu progreso, marcadores, subrayados y notas se mantienen al día entre el teléfono y la tablet. Tus archivos se quedan en el dispositivo salvo que elijas guardar una copia en la nube."
      />

      <View className="gap-3">
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="Correo electrónico"
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          placeholderTextColor="#9C978F"
          className="rounded-xl border border-black/10 bg-white px-4 py-3.5 text-base text-ink dark:border-white/15 dark:bg-white/5 dark:text-ink-dark"
          accessibilityLabel="Correo electrónico"
        />
        <TextInput
          value={password}
          onChangeText={setPassword}
          placeholder="Contraseña"
          secureTextEntry
          autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
          textContentType={mode === 'signIn' ? 'password' : 'newPassword'}
          placeholderTextColor="#9C978F"
          onSubmitEditing={submit}
          returnKeyType="go"
          className="rounded-xl border border-black/10 bg-white px-4 py-3.5 text-base text-ink dark:border-white/15 dark:bg-white/5 dark:text-ink-dark"
          accessibilityLabel="Contraseña"
        />
      </View>

      {message ? (
        <Text
          accessibilityLiveRegion="polite"
          className={`text-sm leading-5 ${message.kind === 'error' ? 'text-[#C0392B]' : 'text-ink dark:text-ink-dark'}`}>
          {message.text}
        </Text>
      ) : null}

      <Pressable
        onPress={submit}
        disabled={busy}
        accessibilityRole="button"
        className="items-center rounded-xl bg-accent py-4 active:opacity-80">
        {busy ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text className="text-base font-semibold text-white">{mode === 'signIn' ? 'Iniciar sesión' : 'Crear cuenta'}</Text>
        )}
      </Pressable>

      <Pressable
        onPress={() => {
          setMode(mode === 'signIn' ? 'signUp' : 'signIn');
          setMessage(null);
        }}
        accessibilityRole="button"
        className="items-center py-2">
        <Text className="text-[15px] text-accent">
          {mode === 'signIn' ? '¿No tienes cuenta? Crear una' : '¿Ya tienes cuenta? Iniciar sesión'}
        </Text>
      </Pressable>
    </View>
  );
}

function SignedIn() {
  const status = useSyncStatus();
  const syncing = status.phase === 'syncing';

  function signOut() {
    Alert.alert(
      '¿Cerrar sesión?',
      'Tus libros, progreso y notas se quedan en este dispositivo. Dejarán de sincronizarse hasta que vuelvas a entrar.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Cerrar sesión', style: 'destructive', onPress: () => supabase?.auth.signOut() },
      ],
    );
  }

  return (
    <View className="gap-6">
      <View className="gap-1">
        <Text className="text-sm text-ink-muted">Sesión iniciada como</Text>
        <Text className="text-lg font-semibold text-ink dark:text-ink-dark">{status.email}</Text>
      </View>

      <View className="gap-3 rounded-2xl bg-black/[0.04] p-4 dark:bg-white/[0.06]">
        <View className="flex-row items-center gap-2">
          {syncing ? <ActivityIndicator size="small" color="#B4532A" /> : <Cloud size={18} color="#B4532A" />}
          <Text className="text-[15px] font-medium text-ink dark:text-ink-dark" accessibilityLiveRegion="polite">
            {syncing
              ? 'Sincronizando…'
              : status.phase === 'error'
                ? 'No se pudo sincronizar'
                : status.lastSyncedAt
                  ? `Sincronizado ${relativeTime(status.lastSyncedAt)}`
                  : 'Pendiente de sincronizar'}
          </Text>
        </View>
        {status.error ? <Text className="text-sm leading-5 text-[#C0392B]">{status.error}</Text> : null}
        <Pressable
          onPress={() => syncNow()}
          disabled={syncing}
          accessibilityRole="button"
          className="flex-row items-center justify-center gap-2 rounded-xl border border-accent py-3 active:opacity-70">
          <RefreshCw size={17} color="#B4532A" />
          <Text className="font-semibold text-accent">Sincronizar ahora</Text>
        </Pressable>
      </View>

      <Text className="text-sm leading-5 text-ink-muted">
        Se sincronizan el progreso, el estado de cada libro, favoritos, marcadores, subrayados, notas y el historial
        de lectura. Para tener también el archivo en otro dispositivo, mantén pulsado un libro en la biblioteca y
        elige «Guardar copia en la nube».
      </Text>

      <Pressable onPress={signOut} accessibilityRole="button" className="flex-row items-center gap-2 self-start py-2">
        <LogOut size={18} color="#C0392B" />
        <Text className="text-[15px] text-[#C0392B]">Cerrar sesión</Text>
      </Pressable>
    </View>
  );
}

function Info({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-2">
        {icon}
        <Text className="text-lg font-semibold text-ink dark:text-ink-dark">{title}</Text>
      </View>
      <Text className="text-[15px] leading-6 text-ink-muted">{text}</Text>
    </View>
  );
}

function authError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/invalid login credentials/i.test(msg)) return 'Correo o contraseña incorrectos.';
  if (/email not confirmed/i.test(msg)) return 'Falta confirmar el correo: abre el enlace que te enviamos.';
  if (/already registered/i.test(msg)) return 'Ya existe una cuenta con ese correo. Inicia sesión.';
  if (/network request failed/i.test(msg)) return 'Sin conexión. Inténtalo de nuevo.';
  if (/rate limit/i.test(msg)) return 'Demasiados intentos. Espera un momento.';
  return msg;
}

function relativeTime(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'hace un momento';
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  return new Date(ts).toLocaleDateString();
}
