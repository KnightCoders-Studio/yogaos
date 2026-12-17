import { redirect } from 'next/navigation';

export default function LegacySequenceEntry() {
  redirect('/sequences-v2/new');
}
