export type AcademyJourney = 'student' | 'training' | 'careers';
export function isJourney(value: unknown): value is AcademyJourney {return value==='student'||value==='training'||value==='careers';}
export function allowsCourse(journey: unknown,kind: string){return isJourney(journey)&&(journey==='student'?kind!=='YTTC':kind==='YTTC');}
export function allowsRecruitment(journey: unknown){return journey==='careers';}
export function journeyCourseFilter(journey: unknown){return journey==='student'?{not:'YTTC'}:'YTTC';}
