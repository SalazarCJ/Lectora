import { useLocalSearchParams } from 'expo-router';

import { ReaderScreen } from '@/features/reader/screens/reader-screen';

export default function ReaderRoute() {
  const { bookId } = useLocalSearchParams<{ bookId: string }>();
  // key: al cambiar de libro se monta un lector nuevo (posición, sesión y auto-guardado propios)
  return <ReaderScreen key={bookId} bookId={bookId} />;
}
