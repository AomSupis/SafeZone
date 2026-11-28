// Care services on the Health tab (backend/care_services.py): future integrations, shown as "Coming soon / demo".
// No React and no runtime imports, so the node tests can load this file directly.

export type CareServiceId = 'hospital_transport' | 'checkup_booking';
export type CareService = { id: CareServiceId; name: string; description: string; state: 'coming_soon' | 'available' };
export type CareServicesView = { patient_id: string; demo: true; label: string; writable: boolean; services: CareService[] };
export type CareLang = 'en' | 'th';

/** Shown before the API answers, or if it is down: both services are coming soon either way. */
export const DEFAULT_SERVICES: CareServiceId[] = ['hospital_transport', 'checkup_booking'];

export const CARE_WORDS = {
  en: {
    title: 'Care services', intro: 'Planned integrations. Nothing is booked in this demo.', badge: 'Coming soon · demo',
    names: { hospital_transport: 'Hospital transport', checkup_booking: 'Check-up booking' } as Record<CareServiceId, string>,
    descs: {
      hospital_transport: 'Book a ride to and from hospital appointments, with an escort if needed.',
      checkup_booking: 'Book routine check-ups and follow-up appointments.',
    } as Record<CareServiceId, string>,
    tryDemo: 'Preview', sent: 'Coming soon. Nothing was booked or sent.', offline: 'Available in the demo only.',
  },
  th: {
    title: 'บริการดูแล', intro: 'บริการที่วางแผนจะเชื่อมต่อในอนาคต เดโมนี้ยังไม่มีการจองจริง', badge: 'เร็ว ๆ นี้ · เดโม',
    names: { hospital_transport: 'รถรับส่งโรงพยาบาล', checkup_booking: 'จองตรวจสุขภาพ' } as Record<CareServiceId, string>,
    descs: {
      hospital_transport: 'จองรถไปกลับนัดหมายที่โรงพยาบาล พร้อมผู้ช่วยดูแลระหว่างทางหากต้องการ',
      checkup_booking: 'จองตรวจสุขภาพประจำและนัดติดตามอาการ',
    } as Record<CareServiceId, string>,
    tryDemo: 'ดูตัวอย่าง', sent: 'เร็ว ๆ นี้ ยังไม่มีการจองหรือส่งข้อมูลใด ๆ', offline: 'ใช้ได้เฉพาะในเดโม',
  },
};

/** Rows to show: the API's list when there is one (known ids only), else the defaults, always in EN/TH copy. */
export function careRows(lang: CareLang, view: CareServicesView | null) {
  const w = CARE_WORDS[lang];
  const ids = view ? view.services.map((s) => s.id).filter((id): id is CareServiceId => id in w.names) : DEFAULT_SERVICES;
  return ids.map((id) => ({ id, name: w.names[id], description: w.descs[id], badge: w.badge }));
}
