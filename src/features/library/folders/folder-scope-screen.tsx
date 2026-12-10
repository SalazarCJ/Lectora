import { router } from 'expo-router';
import { Folder, FolderOpen, Square, SquareCheck } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, Text, useColorScheme, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/components/screen-header';

import { startLibraryScan } from '../hooks/use-library-scan.ts';
import { FileScannerService } from '../services/file-scanner.service.ts';
import { LibraryRootsService } from '../services/library-roots.service.ts';
import { cleanDisplayText } from '../parsers/display-text.ts';
import { buildFolderTree, collapseSelection, findOverlap, type FolderNode, isSameOrInsidePath } from './folder-tree.ts';

const ACCENT = '#B4532A';

type Props = { uri: string; label: string; from: 'onboarding' | 'other' };

type Load =
  | { phase: 'scanning'; found: number }
  | { phase: 'ready'; nodes: FolderNode[]; alreadyIn: string | null }
  | { phase: 'error'; message: string };

/**
 * Tras elegir una carpeta en el selector del sistema: muestra sus subcarpetas con libros
 * (y cuántos tiene cada una) y deja elegir el alcance antes de añadir nada:
 * toda la carpeta, o solo una o varias subcarpetas.
 */
export function FolderScopeScreen({ uri, label, from }: Props) {
  const dark = useColorScheme() === 'dark';
  const muted = dark ? '#9C978F' : '#6B6862';
  const [load, setLoad] = useState<Load>({ phase: 'scanning', found: 0 });
  const [selected, setSelected] = useState<Set<string>>(() => new Set(['']));
  const [saving, setSaving] = useState(false);

  // Recorrido rápido (sin huellas ni portadas) solo para ver la estructura
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const files = await FileScannerService.scan(uri, {
          signal: controller.signal,
          onFile: (_f, found) => found % 20 === 0 && setLoad({ phase: 'scanning', found }),
        });
        const roots = await LibraryRootsService.list();
        const overlap = findOverlap(uri, roots.map((r) => r.uri));
        const alreadyIn =
          overlap && overlap.kind !== 'contains' ? (roots.find((r) => r.uri === overlap.uri)?.label ?? label) : null;
        setLoad({ phase: 'ready', nodes: buildFolderTree(files.map((f) => f.relativePath), label), alreadyIn });
      } catch (e) {
        if (!controller.signal.aborted) {
          setLoad({ phase: 'error', message: e instanceof Error ? e.message : String(e) });
        }
      }
    })();
    return () => controller.abort();
  }, [uri, label]);

  const nodes = load.phase === 'ready' ? load.nodes : [];
  const chosen = useMemo(() => collapseSelection(selected), [selected]);
  const chosenNodes = nodes.filter((n) => chosen.includes(n.path));
  const chosenBooks = chosenNodes.reduce((sum, n) => sum + n.bookCount, 0);

  function toggle(node: FolderNode) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(node.path)) {
        next.delete(node.path);
        return next;
      }
      if (node.path === '') return new Set(['']); // toda la carpeta: el resto sobra
      next.delete('');
      // Elegir una carpeta incluye sus subcarpetas: se quitan las que ya estaban marcadas
      for (const p of [...next]) if (isSameOrInsidePath(p, node.path)) next.delete(p);
      next.add(node.path);
      return next;
    });
  }

  function confirm() {
    if (!chosen.length) return;
    const names = chosenNodes.map((n) => `• ${n.path ? n.path.split('/').join(' › ') : `Toda «${label}»`}`).join('\n');
    Alert.alert(
      chosen.length === 1 ? '¿Añadir esta carpeta?' : `¿Añadir ${chosen.length} carpetas?`,
      `${names}\n\nSe buscarán ${chosenBooks} ${chosenBooks === 1 ? 'libro' : 'libros'}${
        chosen.includes('') ? ', incluidas todas las subcarpetas' : ' (con sus subcarpetas)'
      }. Lectora solo lee los archivos: nunca los modifica, mueve ni borra.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Añadir', onPress: save },
      ],
    );
  }

  async function save() {
    setSaving(true);
    try {
      const result = await LibraryRootsService.addSelection({ uri, label }, chosen);
      if (result.added.length) startLibraryScan();
      const notes = [
        result.skipped.length ? `Ya estaban en tu biblioteca: ${result.skipped.join(', ')}.` : null,
        result.replaced.length
          ? `Sustituyen a: ${result.replaced.join(', ')} (sus libros y tu progreso se conservan).`
          : null,
      ].filter(Boolean);
      if (notes.length) Alert.alert('Carpetas añadidas', notes.join('\n\n'));
      leave();
    } catch (e) {
      Alert.alert('No se pudo añadir', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  function leave() {
    if (from === 'onboarding') router.replace('/library');
    else if (router.canGoBack()) router.back();
    else router.replace('/library');
  }

  return (
    <SafeAreaView className="flex-1 bg-paper dark:bg-paper-dark" edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader title="Elegir alcance" />
      <Text className="px-5 pb-3 text-[15px] leading-[21px] text-ink-muted">
        Elige si quieres usar toda «{label}» o solo algunas de sus carpetas. Puedes cambiarlo luego en Carpetas
        escaneadas.
      </Text>

      {load.phase === 'scanning' ? (
        <View className="flex-1 items-center justify-center gap-3">
          <ActivityIndicator color={ACCENT} />
          <Text className="text-sm text-ink-muted">
            Buscando libros{load.found ? `… ${load.found}` : '…'}
          </Text>
        </View>
      ) : load.phase === 'error' ? (
        <View className="flex-1 items-center justify-center px-10">
          <Text className="text-center text-base text-ink dark:text-ink-dark">{load.message}</Text>
        </View>
      ) : (
        <>
          {load.alreadyIn ? (
            <View className="mx-5 mb-3 rounded-xl bg-amber-100 p-3">
              <Text className="text-sm text-amber-900">
                Esta carpeta ya está en tu biblioteca (dentro de «{load.alreadyIn}»). No hace falta añadirla otra vez.
              </Text>
            </View>
          ) : null}
          <FlatList
            data={nodes}
            keyExtractor={(n) => n.path || '/'}
            contentContainerStyle={{ paddingBottom: 24 }}
            renderItem={({ item }) => {
              const own = selected.has(item.path);
              const inherited = !own && chosen.some((p) => p !== item.path && isSameOrInsidePath(item.path, p));
              return (
                <FolderRow
                  node={item}
                  rootLabel={label}
                  checked={own || inherited}
                  inherited={inherited}
                  muted={muted}
                  onPress={() => toggle(item)}
                />
              );
            }}
          />
          <View className="gap-2 border-t border-black/10 px-5 pt-3 dark:border-white/10">
            <Text className="text-center text-[13px] text-ink-muted">
              {chosen.length
                ? `${chosenBooks} ${chosenBooks === 1 ? 'libro' : 'libros'} en ${chosen.length} ${
                    chosen.length === 1 ? 'carpeta' : 'carpetas'
                  }`
                : 'Elige al menos una carpeta'}
            </Text>
            <Pressable
              onPress={confirm}
              disabled={!chosen.length || saving}
              accessibilityRole="button"
              className={`mb-2 flex-row items-center justify-center gap-2 rounded-2xl bg-accent py-4 active:opacity-80 ${
                !chosen.length ? 'opacity-40' : ''
              }`}>
              {saving ? <ActivityIndicator color="#fff" /> : null}
              <Text className="text-base font-semibold text-white">Añadir a la biblioteca</Text>
            </Pressable>
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

function FolderRow({
  node,
  rootLabel,
  checked,
  inherited,
  muted,
  onPress,
}: {
  node: FolderNode;
  rootLabel: string;
  checked: boolean;
  inherited: boolean;
  muted: string;
  onPress: () => void;
}) {
  const isRoot = node.path === '';
  const Icon = isRoot ? FolderOpen : Folder;
  const Check = checked ? SquareCheck : Square;
  const count = `${node.bookCount} ${node.bookCount === 1 ? 'libro' : 'libros'}`;
  return (
    <Pressable
      onPress={onPress}
      disabled={inherited}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled: inherited }}
      accessibilityLabel={`${isRoot ? `Toda la carpeta ${rootLabel}` : node.name}, ${count}${
        inherited ? ', incluida en la carpeta elegida' : ''
      }`}
      style={{ paddingLeft: 20 + Math.min(node.depth, 6) * 18 }}
      className={`flex-row items-center gap-3 py-3 pr-5 active:bg-black/5 dark:active:bg-white/10 ${
        isRoot ? 'border-b border-black/10 dark:border-white/10' : ''
      }`}>
      <Check size={22} color={checked ? ACCENT : muted} style={{ opacity: inherited ? 0.5 : 1 }} />
      <Icon size={20} color={muted} />
      <View className="flex-1">
        <Text numberOfLines={1} className="text-[15px] font-medium text-ink dark:text-ink-dark">
          {isRoot ? `Toda la carpeta «${rootLabel}»` : cleanDisplayText(node.name) || node.name}
        </Text>
        <Text className="text-xs text-ink-muted">
          {count}
          {isRoot ? ' · incluye todas las subcarpetas' : inherited ? ' · incluida' : ''}
        </Text>
      </View>
    </Pressable>
  );
}
