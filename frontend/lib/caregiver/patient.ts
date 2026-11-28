// The demo household. Nok works in Bangkok. Her mother, ยายสาย, has early-stage dementia and lives in the
// Pak Phraek area of Mueang Kanchanaburi with Nok's sister, Nam, who looks after her every day.
// Real places are real; the home and the friend's house are made-up spots on real streets.
// No React and no runtime imports, so the node tests can load this file directly.

export type Coord = [number, number]; // [longitude, latitude]
type Name = { en: string; th: string };

export const HOME_AT: Coord = [99.5305, 14.019];

export type DemoPlaceKind = 'home' | 'family' | 'shops' | 'health' | 'temple' | 'park' | 'other';
export type DemoPlace = { id: string; name: Name; kind: DemoPlaceKind; at: Coord; radius: number; note: string };

export const PLACES: DemoPlace[] = [
  { id: 'home', name: { en: 'Home', th: 'บ้าน' }, kind: 'home', at: HOME_AT, radius: 300, note: 'Demo location in the town centre' },
  // 1.15 km on foot from home, about 15 minutes at her pace.
  { id: 'friend', name: { en: "Yai Boon's house", th: 'บ้านยายบุญ' }, kind: 'other', at: [99.5375, 14.0195], radius: 120, note: 'Her friend. A 15 minute walk, where she often goes' },
  { id: 'temple', name: { en: 'Wat Thewa Sangkharam', th: 'วัดเทวสังฆาราม' }, kind: 'temple', at: [99.52646, 14.02698], radius: 150, note: 'Saturday merit-making with Nam' },
  { id: 'market', name: { en: 'Chukdon Market', th: 'ตลาดจุกโดน' }, kind: 'shops', at: [99.53378, 14.0128], radius: 150, note: 'Local market' },
  { id: 'hospital', name: { en: 'Phahol Hospital', th: 'โรงพยาบาลพหลพลพยุหเสนา' }, kind: 'health', at: [99.54653, 14.00575], radius: 250, note: 'Regular appointments. About 3 km by road' },
];

export const place = (id: string): DemoPlace => PLACES.find((p) => p.id === id) ?? PLACES[0];

/** The way she usually walks from home to her friend's house (OpenStreetMap footpaths, simplified). */
export const USUAL_ROUTE: Coord[] = [
  [99.53045, 14.01917], [99.53154, 14.01949], [99.53126, 14.0205], [99.53463, 14.02153],
  [99.53512, 14.02026], [99.53644, 14.02036], [99.53691, 14.01903], [99.53759, 14.01928],
];

/** People, so a name saved in one language shows in the other. */
export type PersonId = 'nok' | 'nam' | 'friend' | 'nurse' | 'grandkids';
export const PEOPLE: { id: PersonId; name: Name }[] = [
  { id: 'nok', name: { en: 'Nok', th: 'นก' } },
  { id: 'nam', name: { en: 'Nam', th: 'น้ำ' } },
  { id: 'friend', name: { en: 'Yai Boon', th: 'ยายบุญ' } },
  { id: 'nurse', name: { en: 'Nurse Mali', th: 'พยาบาลมะลิ' } },
  { id: 'grandkids', name: { en: 'The grandchildren', th: 'หลานๆ' } },
];
export const person = (id: PersonId): Name => PEOPLE.find((p) => p.id === id)!.name;

const LABELS: Name[] = [...PLACES.map((p) => p.name), ...PEOPLE.map((p) => p.name),
  { en: 'Visit Yai Boon', th: 'เยี่ยมยายบุญ' },
  { en: 'Doctor appointment', th: 'นัดพบแพทย์' },
  { en: 'Saturday merit-making', th: 'ทำบุญวันเสาร์' },
];

/** Show a place or person name in `lang`. Names we do not know (typed by the family) are left as they are. */
export function localise(name: string, lang: 'en' | 'th'): string {
  const zone = /^(?:Zone|เขต) (\d+)$/.exec(name);
  if (zone) return `${lang === 'th' ? 'เขต' : 'Zone'} ${zone[1]}`;
  const hit = LABELS.find((l) => l.en === name || l.th === name);
  return hit ? hit[lang] : name;
}
