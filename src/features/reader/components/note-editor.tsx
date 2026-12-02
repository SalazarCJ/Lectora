import { Trash } from 'lucide-react-native';
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HIGHLIGHT_COLORS, type HighlightColor } from '@/db/schema';

import { HIGHLIGHT_FILL, type ReaderTheme } from '../theme/reader-themes.ts';

export type NoteDraft = {
  /** null = nota nueva */
  highlightId: string | null;
  quote: string | null;
  note: string;
  color: HighlightColor;
  page: number | null;
};

type Props = {
  draft: NoteDraft | null;
  theme: ReaderTheme;
  canDraw: boolean;
  onSave: (draft: NoteDraft) => void;
  onDelete: (highlightId: string) => void;
  onClose: () => void;
};

/** Editor de nota: nueva (sobre una selección o la página) o edición de un subrayado. */
export function NoteEditor({ draft, theme, canDraw, onSave, onDelete, onClose }: Props) {
  return (
    <Modal visible={!!draft} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {draft ? (
        <Editor
          key={draft.highlightId ?? 'new'}
          draft={draft}
          theme={theme}
          canDraw={canDraw}
          onSave={onSave}
          onDelete={onDelete}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  );
}

function Editor({ draft, theme, canDraw, onSave, onDelete, onClose }: Props & { draft: NoteDraft }) {
  const [note, setNote] = useState(draft.note);
  const [color, setColor] = useState<HighlightColor>(draft.color);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top', 'bottom']}>
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View className="flex-row items-center justify-between px-5 py-3">
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button">
            <Text style={{ color: theme.muted }} className="text-base">
              Cancelar
            </Text>
          </Pressable>
          <Text style={{ color: theme.text }} className="text-base font-semibold">
            {draft.highlightId ? 'Editar nota' : 'Nueva nota'}
          </Text>
          <Pressable onPress={() => onSave({ ...draft, note: note.trim(), color })} hitSlop={8} accessibilityRole="button">
            <Text style={{ color: theme.accent }} className="text-base font-semibold">
              Guardar
            </Text>
          </Pressable>
        </View>

        <View className="flex-1 gap-4 px-5 pt-2">
          {draft.quote ? (
            <View style={{ borderLeftColor: HIGHLIGHT_FILL[color] }} className="border-l-4 pl-3">
              <Text numberOfLines={6} style={{ color: theme.text }} className="font-serif text-[15px] leading-6">
                {draft.quote}
              </Text>
            </View>
          ) : (
            <Text style={{ color: theme.muted }} className="text-sm">
              Nota en la página {draft.page ?? '—'}
            </Text>
          )}

          {draft.quote && canDraw ? (
            <View className="flex-row gap-3">
              {HIGHLIGHT_COLORS.map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setColor(c)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: c === color }}
                  style={{
                    backgroundColor: HIGHLIGHT_FILL[c],
                    borderColor: c === color ? theme.text : 'transparent',
                  }}
                  className="h-8 w-8 rounded-full border-2"
                />
              ))}
            </View>
          ) : null}

          <TextInput
            value={note}
            onChangeText={setNote}
            autoFocus
            multiline
            placeholder="Escribe tu nota…"
            placeholderTextColor={theme.muted}
            style={{ color: theme.text, borderColor: theme.chromeBorder, textAlignVertical: 'top' }}
            className="min-h-40 rounded-xl border p-3 text-base leading-6"
            accessibilityLabel="Texto de la nota"
          />

          {draft.highlightId ? (
            <Pressable
              onPress={() => onDelete(draft.highlightId!)}
              accessibilityRole="button"
              className="flex-row items-center gap-2 self-start py-2">
              <Trash size={18} color="#C0392B" />
              <Text className="text-[15px] text-[#C0392B]">Eliminar subrayado y nota</Text>
            </Pressable>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
