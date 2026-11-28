import { notFound } from 'next/navigation';
import CaregiverApp from '../../components/caregiver/CaregiverApp';
import { TOP_LEVEL } from '../../lib/caregiver/routes';

// Every caregiver screen has its own URL (/outings, /alerts/<key>, /settings/zones, ...); the app reads it on load.
// /demo, /checkin/<token> and /simulator are their own routes and win over this one.
export default async function Page({ params }: { params: Promise<{ screen?: string[] }> }) {
  const { screen = [] } = await params;
  if (screen.length && !TOP_LEVEL.has(screen[0])) notFound();
  return <CaregiverApp />;
}
