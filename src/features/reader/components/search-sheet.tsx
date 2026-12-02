import { Search, X } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { type SearchHit } from '../engines/types.ts';
import { type ReaderTheme } from '../theme/reader-themes.ts';

type Props = {
  visible: boolean;
  theme: ReaderTheme;
  onClose: () => void;
  search: (query: string) => Promise<SearchHit[]>;
  onSelect: (hit: SearchHit) => void;
};

/** Búsqueda dentro del libro. Conserva la última búsqueda al cerrar y reabrir. */
export function SearchSheet({ visible, theme, onClose, search, onSelect }: Props) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);

  async function run() {
    const q = query.trim();
    if (q.length < 2) return;
    const id = ++requestId.current;
    setLoading(true);
    try {
      const result = await search(q);
      if (id === requestId.current) setHits(result);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top', 'bottom']}>
        <View className="flex-row items-center gap-3 px-4 pb-3 pt-3">
          <View
            style={{ borderColor: theme.chromeBorder }}
            className="flex-1 flex-row items-center gap-2 rounded-xl border px-3">
            <Search size={18} color={theme.muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={run}
              autoFocus
              returnKeyType="search"
              placeholder="Buscar palabra o frase"
              placeholderTextColor={theme.muted}
              style={{ color: theme.text }}
              className="flex-1 py-2.5 text-base"
              accessibilityLabel="Buscar en el libro"
            />
          </View>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Cerrar búsqueda">
            <X size={22} color={theme.muted} />
          </Pressable>
        </View>

        {loading ? (
          <ActivityIndicator className="mt-10" color={theme.accent} />
        ) : hits ? (
          <FlatList
            data={hits}
            keyExtractor={(h) => h.id}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              <Text style={{ color: theme.muted }} className="px-5 pb-2 text-xs">
                {hits.length === 0
                  ? 'Sin resultados.'
                  : `${hits.length}${hits.length >= 200 ? '+' : ''} resultado${hits.length === 1 ? '' : 's'}`}
              </Text>
            }
            renderItem={({ item }) => (
              <Pressable
                onPress={() => {
                  onSelect(item);
                  onClose();
                }}
                className="gap-1 px-5 py-3 active:opacity-60">
                <Text style={{ color: theme.text }} className="text-[15px] leading-5">
                  <Excerpt hit={item} accent={theme.accent} />
                </Text>
                {item.page ? (
                  <Text style={{ color: theme.muted }} className="text-xs">
                    Pág. {item.page}
                  </Text>
                ) : null}
              </Pressable>
            )}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

function Excerpt({ hit, accent }: { hit: SearchHit; accent: string }) {
  if (hit.matchStart == null || hit.matchLength == null) return <>{hit.excerpt}</>;
  const a = hit.excerpt.slice(0, hit.matchStart);
  const b = hit.excerpt.slice(hit.matchStart, hit.matchStart + hit.matchLength);
  const c = hit.excerpt.slice(hit.matchStart + hit.matchLength);
  return (
    <>
      {a}
      <Text style={{ color: accent, fontWeight: '700' }}>{b}</Text>
      {c}
    </>
  );
}
