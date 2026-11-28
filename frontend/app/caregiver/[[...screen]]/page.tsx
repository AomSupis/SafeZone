import { notFound } from 'next/navigation';
import DemoHome from '../../../components/entry/DemoHome';
import { TOP_LEVEL } from '../../../lib/caregiver/routes';

// Every caregiver screen has its own URL (/caregiver/outings, /caregiver/alerts/<key>, ...); the app reads it on load.
export default async function CaregiverPage({ params }: { params: Promise<{ screen?: string[] }> }) {
  const { screen = [] } = await params;
  if (screen.length && !TOP_LEVEL.has(screen[0])) notFound();
  return <DemoHome role="caregiver" />;
}
