import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';

import { LibraryRootsService } from '@/features/library/services/library-roots.service';

/** Decide la pantalla inicial: onboarding si aún no hay carpeta elegida, si no la biblioteca. */
export default function Index() {
  const [target, setTarget] = useState<'/onboarding' | '/library' | null>(null);

  useEffect(() => {
    LibraryRootsService.hasUserRoot().then((has) => setTarget(has ? '/library' : '/onboarding'));
  }, []);

  if (!target) return null;
  return <Redirect href={target} />;
}
