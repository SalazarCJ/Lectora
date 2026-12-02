import '../global.css';

import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { db } from '@/db/client';
import migrations from '@/db/migrations/migrations';
import { startSyncEngine } from '@/features/sync/sync-engine';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { success, error } = useMigrations(db, migrations);

  useEffect(() => {
    if (success || error) SplashScreen.hideAsync();
    // La sincronización arranca cuando la base de datos local ya está migrada
    if (success) startSyncEngine();
  }, [success, error]);

  if (error) {
    return (
      <View className="flex-1 items-center justify-center bg-paper p-6">
        <Text className="text-center text-base text-ink">
          No se pudo preparar la base de datos local.{'\n'}
          {error.message}
        </Text>
      </View>
    );
  }
  if (!success) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="reader/[bookId]" options={{ animation: 'fade', gestureEnabled: false }} />
      </Stack>
    </GestureHandlerRootView>
  );
}
