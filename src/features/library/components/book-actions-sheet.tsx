import { Image } from 'expo-image';
import {
  BookOpen,
  CircleCheck,
  EyeOff,
  FolderOpen,
  Heart,
  HeartOff,
  Info,
  RotateCcw,
  X,
} from 'lucide-react-native';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import Animated, { Easing, ReduceMotion, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatLabel } from '../parsers/formats.ts';
import { type BookMenuAction, type BookMenuActionId, bookMenuActions } from '../selectors/book-menu.ts';
import { type LibraryItem, readingStateOf } from '../selectors/library-selectors.ts';
import { TypographicCover } from './typographic-cover.tsx';

type Props = {
  item: LibraryItem | null;
  dark: boolean;
  /** Solo se llama al tocar una acción. Cerrar el menú NO llama a esto. */
  onAction: (id: BookMenuActionId, item: LibraryItem) => void;
  onClose: () => void;
};

const SHEET_IN = SlideInDown.duration(240).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System);
const ACCENT = '#B4532A';
const COVER = 48;

/**
 * Menú contextual al mantener pulsado un libro.
 * Se sale sin cambiar nada tocando el fondo, con la X, con "Cancelar" o con Atrás.
 */
export function BookActionsSheet({ item, dark, onAction, onClose }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={!!item}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose} // botón/gesto Atrás de Android
    >
      <View className="flex-1 justify-end">
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Cerrar menú sin cambiar nada"
          className="absolute inset-0 bg-black/40"
        />
        {item ? (
          <Animated.View
            entering={SHEET_IN}
            style={{ paddingBottom: insets.bottom + 12, maxHeight: '85%' }}
            className="rounded-t-[28px] bg-paper pt-3 dark:bg-[#1A1918]"
            accessibilityViewIsModal>
            <View className="mb-3 h-1 w-9 self-center rounded-full bg-black/15 dark:bg-white/15" />
            <Header item={item} dark={dark} onClose={onClose} />
            <ScrollView bounces={false}>
              {bookMenuActions(item).map((action) => (
                <ActionRow
                  key={action.id}
                  action={action}
                  item={item}
                  dark={dark}
                  onPress={() => {
                    onClose();
                    onAction(action.id, item);
                  }}
                />
              ))}
            </ScrollView>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              className="mx-5 mt-2 items-center rounded-2xl bg-black/5 py-3.5 active:opacity-70 dark:bg-white/10">
              <Text className="text-base font-semibold text-ink dark:text-ink-dark">Cancelar</Text>
            </Pressable>
          </Animated.View>
        ) : null}
      </View>
    </Modal>
  );
}

function Header({ item, dark, onClose }: { item: LibraryItem; dark: boolean; onClose: () => void }) {
  return (
    <View className="flex-row items-center gap-3 border-b border-black/10 px-5 pb-3 dark:border-white/10">
      <View style={{ width: COVER, height: COVER * 1.5 }} className="overflow-hidden rounded-[3px] bg-black/5">
        {item.coverPath ? (
          <Image source={{ uri: item.coverPath }} style={{ width: COVER, height: COVER * 1.5 }} contentFit="cover" />
        ) : (
          <TypographicCover title={item.title} author={item.author} format={item.format} width={COVER} />
        )}
      </View>
      <View className="flex-1">
        <Text numberOfLines={2} className="text-base font-semibold text-ink dark:text-ink-dark">
          {item.title}
        </Text>
        <Text numberOfLines={1} className="text-[13px] text-ink-muted">
          {[item.author, formatLabel(item.format)].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Pressable
        onPress={onClose}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Cerrar sin cambiar nada"
        className="rounded-full p-2 active:bg-black/5 dark:active:bg-white/10">
        <X size={22} color={dark ? '#ECEAE6' : '#1C1B1A'} />
      </Pressable>
    </View>
  );
}

function ActionIcon({ action, item, color }: { action: BookMenuAction; item: LibraryItem; color: string }) {
  const p = { size: 21, color };
  switch (action.id) {
    case 'open':
      return <BookOpen {...p} />;
    case 'details':
      return <Info {...p} />;
    case 'favorite':
      return item.isFavorite ? <HeartOff {...p} /> : <Heart {...p} />;
    case 'finished':
      return readingStateOf(item) === 'finished' ? <RotateCcw {...p} /> : <CircleCheck {...p} />;
    case 'folder':
      return <FolderOpen {...p} />;
    case 'hide':
      return <EyeOff {...p} />;
  }
}

function ActionRow({
  action,
  item,
  dark,
  onPress,
}: {
  action: BookMenuAction;
  item: LibraryItem;
  dark: boolean;
  onPress: () => void;
}) {
  const color = action.id === 'open' && !action.disabled ? ACCENT : dark ? '#ECEAE6' : '#1C1B1A';
  return (
    <Pressable
      onPress={onPress}
      disabled={action.disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!action.disabled }}
      accessibilityHint={action.hint}
      className={`flex-row items-center gap-4 px-5 py-3.5 active:bg-black/5 dark:active:bg-white/10 ${
        action.disabled ? 'opacity-40' : ''
      }`}>
      <ActionIcon action={action} item={item} color={color} />
      <View className="flex-1">
        <Text
          style={action.id === 'open' && !action.disabled ? { color: ACCENT } : undefined}
          className="text-[15px] font-medium text-ink dark:text-ink-dark">
          {action.label}
        </Text>
        {action.hint ? (
          <Text numberOfLines={1} className="text-xs text-ink-muted">
            {action.hint}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
