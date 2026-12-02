import 'react-native-url-polyfill/auto';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import { createMMKV } from 'react-native-mmkv';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

/** La app funciona entera sin nube: si faltan las variables, la sincronización se desactiva. */
export const isCloudConfigured = !!(url && anonKey);

// Sesión de Supabase en un almacén MMKV propio (separado de las preferencias)
const authStore = createMMKV({ id: 'lectora-auth' });

export const supabase: SupabaseClient | null = isCloudConfigured
  ? createClient(url!, anonKey!, {
      auth: {
        storage: {
          getItem: (k) => authStore.getString(k) ?? null,
          setItem: (k, v) => authStore.set(k, v),
          removeItem: (k) => {
            authStore.remove(k);
          },
        },
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

// Renovar el token solo con la app en primer plano (recomendación de Supabase para RN)
if (supabase) {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
