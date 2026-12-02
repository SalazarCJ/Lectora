import { useSyncExternalStore } from 'react';

import { INITIAL_PROGRESS, LibraryScanService, type ScanProgress } from '../services/library-scan.service.ts';

/**
 * Estado global del escaneo (fuera de React): el escaneo sigue aunque el usuario cambie
 * de pantalla, y cualquier pantalla puede mostrar el progreso.
 */
let state: ScanProgress = INITIAL_PROGRESS;
let controller: AbortController | null = null;
const listeners = new Set<() => void>();

function setState(next: ScanProgress) {
  state = next;
  listeners.forEach((l) => l());
}

export function isScanning(p: ScanProgress = state) {
  return p.phase === 'scanning' || p.phase === 'indexing' || p.phase === 'extracting';
}

/** Lanza un escaneo completo. Si ya hay uno en curso, devuelve ese mismo. */
let running: Promise<ScanProgress> | null = null;
export function startLibraryScan(): Promise<ScanProgress> {
  if (running) return running;
  controller = new AbortController();
  running = LibraryScanService.scanAll(setState, controller.signal).finally(() => {
    running = null;
    controller = null;
  });
  return running;
}

export function cancelLibraryScan() {
  controller?.abort();
}

export function useLibraryScan() {
  const progress = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
  return { progress, scanning: isScanning(progress), start: startLibraryScan, cancel: cancelLibraryScan };
}
