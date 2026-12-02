import { Search, X } from 'lucide-react-native';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { LIBRARY_FILTERS, type LibraryFilter } from '../selectors/library-selectors.ts';

export function SearchBar({
  value,
  onChange,
  dark,
}: {
  value: string;
  onChange: (v: string) => void;
  dark: boolean;
}) {
  const muted = dark ? '#9C978F' : '#6B6862';
  return (
    <View className="mx-5 flex-row items-center gap-2 rounded-xl bg-black/5 px-3 dark:bg-white/10">
      <Search size={18} color={muted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder="Buscar por título o autor"
        placeholderTextColor={muted}
        returnKeyType="search"
        autoCorrect={false}
        clearButtonMode="never"
        accessibilityLabel="Buscar en la biblioteca"
        className="flex-1 py-2.5 text-base text-ink dark:text-ink-dark"
      />
      {value ? (
        <Pressable onPress={() => onChange('')} hitSlop={10} accessibilityLabel="Borrar búsqueda">
          <X size={16} color={muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function FilterChips({
  value,
  counts,
  onChange,
}: {
  value: LibraryFilter;
  counts: Record<LibraryFilter, number>;
  onChange: (f: LibraryFilter) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerClassName="gap-2 px-5"
      keyboardShouldPersistTaps="handled">
      {LIBRARY_FILTERS.map(({ key, label }) => {
        const active = key === value;
        return (
          <Pressable
            key={key}
            onPress={() => onChange(key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            className={`flex-row items-center gap-1.5 rounded-full px-3.5 py-1.5 ${
              active ? 'bg-ink dark:bg-ink-dark' : 'bg-black/5 dark:bg-white/10'
            }`}>
            <Text
              className={`text-sm font-medium ${
                active ? 'text-paper dark:text-paper-dark' : 'text-ink dark:text-ink-dark'
              }`}>
              {label}
            </Text>
            <Text className={`text-xs ${active ? 'text-paper/70 dark:text-paper-dark/70' : 'text-ink-muted'}`}>
              {counts[key]}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
