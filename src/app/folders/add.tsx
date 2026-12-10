import { useLocalSearchParams } from 'expo-router';

import { FolderScopeScreen } from '@/features/library/folders/folder-scope-screen';

export default function AddFolderRoute() {
  const { uri, label, from } = useLocalSearchParams<{ uri: string; label: string; from?: string }>();
  return <FolderScopeScreen key={uri} uri={uri} label={label} from={from === 'onboarding' ? 'onboarding' : 'other'} />;
}
