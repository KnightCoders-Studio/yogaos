export type Journey='student'|'training'|'careers';
export const journeys:Journey[]=['student','training','careers'];
export const journeyPath=(j:Journey)=>`/${j}`;
export const normalizeJourney=(s:string|null|undefined):Journey=>s==='training'||s==='careers'?s:'student';
/** Pages a visitor may continue to after signing in: an application, or the shop with the product they chose. */
export const safeApplication=(s:string|null)=>s&&(/^\/site\/[^/]+\/apply\/(course|teacher)\/[^/]+$/.test(s)||/^\/shop\?add=[\w-]{1,64}$/.test(s))?s:null;
export function readJourney():Journey{return normalizeJourney(new URLSearchParams(window.location.search).get('mode')||localStorage.getItem('yogaos_academy_journey'));}
export function saveJourney(j:Journey){localStorage.setItem('yogaos_academy_journey',j);window.dispatchEvent(new Event('yogaos-journey-changed'));}
