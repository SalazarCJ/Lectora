import { Share, StickyNote, Trash, X } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, FlatList, Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { type Bookmark, type Highlight } from '@/db/schema';

import { type TocItem } from '../engines/types.ts';
import { HIGHLIGHT_FILL, type ReaderTheme } from '../theme/reader-themes.ts';

type Tab = 'toc' | 'bookmarks' | 'notes';

type Props = {
  visible: boolean;
  theme: ReaderTheme;
  toc: TocItem[];
  bookmarks: Bookmark[];
  highlights: Highlight[];
  currentPage: number | null;
  onClose: () => void;
  onSelectToc: (item: TocItem) => void;
  onSelectAnnotation: (a: { page: number | null; cfi: string | null }) => void;
  onDeleteBookmark: (id: string) => void;
  onEditHighlight: (id: string) => void;
  onExport: () => void;
  onAddPageNote: () => void;
};

/** Hoja con pestañas: Índice · Marcadores · Notas (con exportación a Markdown). */
export function NavigationSheet(props: Props) {
  const { visible, theme, onClose } = props;
  const [tab, setTab] = useState<Tab>(props.toc.length ? 'toc' : 'notes');

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top', 'bottom']}>
        <View className="flex-row items-center justify-between px-4 pb-2 pt-3">
          <View className="flex-row gap-1">
            {(
              [
                ['toc', `Índice`],
                ['bookmarks', `Marcadores (${props.bookmarks.length})`],
                ['notes', `Notas (${props.highlights.length})`],
              ] as const
            ).map(([key, label]) => (
              <Pressable
                key={key}
                onPress={() => setTab(key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === key }}
                style={{ backgroundColor: tab === key ? theme.selection : 'transparent' }}
                className="rounded-full px-3 py-1.5">
                <Text style={{ color: tab === key ? theme.accent : theme.text }} className="text-sm font-medium">
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Cerrar">
            <X size={22} color={theme.muted} />
          </Pressable>
        </View>

        {tab === 'toc' ? <TocList {...props} /> : null}
        {tab === 'bookmarks' ? <BookmarkList {...props} /> : null}
        {tab === 'notes' ? <NotesList {...props} /> : null}
      </SafeAreaView>
    </Modal>
  );
}

function TocList({ toc, theme, currentPage, onSelectToc, onClose }: Props) {
  if (!toc.length) return <Empty theme={theme} text="Este libro no tiene índice." />;
  // Capítulo actual = último con página ≤ página actual (cuando el índice lleva páginas)
  const currentIdx =
    currentPage != null ? toc.reduce((acc, it, i) => (it.page != null && it.page <= currentPage ? i : acc), -1) : -1;
  return (
    <FlatList
      data={toc}
      keyExtractor={(i) => i.id}
      initialScrollIndex={currentIdx > 3 ? currentIdx - 2 : undefined}
      getItemLayout={(_, index) => ({ length: 48, offset: 48 * index, index })}
      renderItem={({ item, index }) => (
        <Pressable
          onPress={() => {
            onSelectToc(item);
            onClose();
          }}
          style={{ height: 48, paddingLeft: 20 + item.depth * 16 }}
          className="flex-row items-center justify-between pr-5 active:opacity-60">
          <Text
            numberOfLines={1}
            style={{ color: index === currentIdx ? theme.accent : theme.text }}
            className={`flex-1 text-[15px] ${item.depth === 0 ? 'font-medium' : ''}`}>
            {item.label}
          </Text>
          {item.page ? (
            <Text style={{ color: theme.muted }} className="pl-3 text-xs">
              {item.page}
            </Text>
          ) : null}
        </Pressable>
      )}
    />
  );
}

function BookmarkList({ bookmarks, theme, onSelectAnnotation, onDeleteBookmark, onClose }: Props) {
  if (!bookmarks.length) {
    return <Empty theme={theme} text="Toca el icono de marcador en la barra superior para guardar la página actual." />;
  }
  return (
    <FlatList
      data={[...bookmarks].sort((a, b) => (a.page ?? 0) - (b.page ?? 0))}
      keyExtractor={(b) => b.id}
      renderItem={({ item }) => (
        <Pressable
          onPress={() => {
            onSelectAnnotation({ page: item.page, cfi: item.epubCfi });
            onClose();
          }}
          className="flex-row items-center justify-between px-5 py-3 active:opacity-60">
          <View className="flex-1">
            <Text style={{ color: theme.text }} className="text-[15px] font-medium">
              Pág. {item.page ?? '—'}
            </Text>
            {item.label ? (
              <Text numberOfLines={1} style={{ color: theme.muted }} className="text-sm">
                {item.label}
              </Text>
            ) : null}
          </View>
          <Pressable
            onPress={() => onDeleteBookmark(item.id)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`Quitar marcador de la página ${item.page}`}>
            <Trash size={18} color={theme.muted} />
          </Pressable>
        </Pressable>
      )}
    />
  );
}

function NotesList({ highlights, theme, onSelectAnnotation, onEditHighlight, onExport, onAddPageNote, onClose }: Props) {
  return (
    <View className="flex-1">
      <Pressable
        onPress={() => {
          onClose();
          onAddPageNote();
        }}
        accessibilityRole="button"
        style={{ borderColor: theme.chromeBorder }}
        className="mx-5 mb-1 flex-row items-center justify-center gap-2 rounded-xl border py-2.5 active:opacity-70">
        <Text style={{ color: theme.accent }} className="text-[15px] font-medium">
          + Nota en la página actual
        </Text>
      </Pressable>
      <FlatList
        data={[...highlights].sort((a, b) => (a.page ?? 0) - (b.page ?? 0) || a.createdAt - b.createdAt)}
        keyExtractor={(h) => h.id}
        ListEmptyComponent={
          <Empty theme={theme} text="Selecciona texto para subrayarlo o añadir una nota. Aparecerán aquí." />
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => {
              onSelectAnnotation({ page: item.page, cfi: item.epubCfiRange });
              onClose();
            }}
            onLongPress={() => onEditHighlight(item.id)}
            className="gap-1.5 px-5 py-3 active:opacity-60">
            {item.text ? (
              <View style={{ borderLeftColor: HIGHLIGHT_FILL[item.color] }} className="border-l-4 pl-3">
                <Text numberOfLines={4} style={{ color: theme.text }} className="font-serif text-[15px] leading-5">
                  {item.text}
                </Text>
              </View>
            ) : null}
            {item.note ? (
              // Icono vectorial en vez de emoji: en Android antiguos el emoji podía salir como recuadro
              <View className="flex-row items-start gap-1.5">
                <StickyNote size={14} color={theme.muted} style={{ marginTop: 3 }} />
                <Text style={{ color: theme.text }} className="flex-1 text-sm">
                  {item.note}
                </Text>
              </View>
            ) : null}
            <Text style={{ color: theme.muted }} className="text-xs">
              Pág. {item.page ?? '—'} · mantén pulsado para editar
            </Text>
          </Pressable>
        )}
      />
      <Pressable
        onPress={() =>
          highlights.length
            ? onExport()
            : Alert.alert('Sin notas', 'Aún no hay subrayados ni notas que exportar en este libro.')
        }
        accessibilityRole="button"
        style={{ backgroundColor: theme.accent }}
        className="mx-5 mb-2 mt-2 flex-row items-center justify-center gap-2 rounded-xl py-3.5 active:opacity-80">
        <Share size={18} color="#fff" />
        <Text className="font-semibold text-white">Exportar notas (Markdown)</Text>
      </Pressable>
    </View>
  );
}

function Empty({ theme, text }: { theme: ReaderTheme; text: string }) {
  return (
    <View className="flex-1 items-center justify-center px-10 py-16">
      <Text style={{ color: theme.muted }} className="text-center text-[15px] leading-6">
        {text}
      </Text>
    </View>
  );
}
