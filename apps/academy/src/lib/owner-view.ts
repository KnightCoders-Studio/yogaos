/**
 * A studio owner can open a student's dashboard from Management. That view lives in this browser tab only
 * (sessionStorage), so it never replaces a login saved in the same browser, and closing the tab ends it.
 */
const FLAG = 'yogaos_owner_view';
const isView = () => { try { return !!sessionStorage.getItem(FLAG); } catch { return false; } };
const store = () => (isView() ? sessionStorage : localStorage);

/** Where the signed-in student or account of this tab is kept. Use it for every yogaos_student_* and yogaos_academy_* key. */
export const signInStorage = {
  getItem: (key: string) => store().getItem(key),
  setItem: (key: string, value: string) => store().setItem(key, value),
  removeItem: (key: string) => store().removeItem(key),
};

export type OwnerView = { studentId: string; fullName: string };
export function readOwnerView(): OwnerView | null {
  try { return JSON.parse(sessionStorage.getItem(FLAG) || 'null') as OwnerView | null; } catch { return null; }
}
export function startOwnerView(view: OwnerView, token: string, journey: 'student' | 'training') {
  sessionStorage.setItem(FLAG, JSON.stringify(view));
  sessionStorage.setItem('yogaos_student_token', token);
  sessionStorage.setItem('yogaos_student_profile', JSON.stringify({ id: view.studentId, fullName: view.fullName }));
  sessionStorage.setItem('yogaos_academy_journey', journey);
}
const MANAGEMENT = (process.env.NEXT_PUBLIC_MANAGEMENT_URL || 'http://localhost:3001').replace(/\/$/, '');
const API = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1').replace(/\/$/, '');
/** Ends the view and goes back to the student in Management. */
export function leaveOwnerView() {
  const view = readOwnerView(), token = sessionStorage.getItem('yogaos_student_token');
  if (token) void fetch(`${API}/public/student-portal/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, keepalive: true }).catch(() => {});
  for (const key of [FLAG, 'yogaos_student_token', 'yogaos_student_profile', 'yogaos_academy_journey']) sessionStorage.removeItem(key);
  window.location.replace(`${MANAGEMENT}/students${view ? `/${encodeURIComponent(view.studentId)}` : ''}`);
}
