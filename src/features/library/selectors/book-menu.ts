/**
 * Acciones del menú contextual de un libro (mantener pulsado). Lógica pura, probada en Node.
 * Cerrar el menú (fondo, botón Cancelar/X o Atrás) no ejecuta ninguna: solo las acciones
 * elegidas explícitamente cambian algo.
 */
import { type LibraryItem, readingStateOf } from './library-selectors.ts';

export type BookMenuActionId = 'open' | 'details' | 'favorite' | 'finished' | 'folder' | 'hide';

export type BookMenuAction = {
  id: BookMenuActionId;
  label: string;
  /** Explicación breve bajo la etiqueta (también para lectores de pantalla). */
  hint?: string;
  disabled?: boolean;
  /** Cambia la visibilidad del libro: se pide confirmación antes. */
  confirm?: boolean;
};

export function bookMenuActions(item: LibraryItem): BookMenuAction[] {
  const state = readingStateOf(item);
  const actions: BookMenuAction[] = [
    item.isMissing
      ? { id: 'open', label: 'Abrir', hint: 'Archivo eliminado o movido: no se puede abrir', disabled: true }
      : {
          id: 'open',
          label: state === 'reading' ? 'Continuar leyendo' : state === 'finished' ? 'Leer de nuevo' : 'Empezar a leer',
        },
    { id: 'details', label: 'Ver detalles y progreso' },
    { id: 'favorite', label: item.isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos' },
    { id: 'finished', label: state === 'finished' ? 'Marcar como no leído' : 'Marcar como terminado' },
  ];
  if (item.rootId) {
    actions.push({ id: 'folder', label: 'Ver en su carpeta', hint: item.relativePath || undefined });
  }
  actions.push({
    id: 'hide',
    label: 'Ocultar de la biblioteca',
    hint: 'El archivo no se borra; puedes volver a mostrarlo desde Carpetas escaneadas',
    confirm: true,
  });
  return actions;
}
