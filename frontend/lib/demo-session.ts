export type DemoRole = 'patient' | 'caregiver';
export type DemoSession = { role: DemoRole; name: string };
export const SESSION_KEY = 'safezone.demo-session.v1';
export const roleHome = (role: DemoRole) => role === 'patient' ? '/patient' : '/caregiver';
export function readDemoSession(): DemoSession | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    return value && (value.role === 'patient' || value.role === 'caregiver') && typeof value.name === 'string' && value.name.trim()
      ? { role: value.role, name: value.name.slice(0, 60) } : null;
  } catch { return null; }
}
