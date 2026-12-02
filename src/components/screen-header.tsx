import { router } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';

/** Cabecera simple con "volver" para pantallas secundarias (cuenta, estadísticas). */
export function ScreenHeader({ title }: { title: string }) {
  return (
    <View className="flex-row items-center gap-1 px-3 pb-2 pt-1">
      <Pressable
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/library'))}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Volver"
        className="rounded-full p-1.5">
        <ChevronLeft size={26} color="#B4532A" />
      </Pressable>
      <Text accessibilityRole="header" className="font-serif text-2xl font-semibold text-ink dark:text-ink-dark">
        {title}
      </Text>
    </View>
  );
}
