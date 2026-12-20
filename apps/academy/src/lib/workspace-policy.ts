import {type Journey,safeApplication} from './journey';
const staffPaths=['/instructor','/teaching','/live','/asana-library','/bookings','/conductor','/media-library','/sequences','/accept-invite','/dashboard','/institute','/admissions','/settings','/billing','/payroll','/students','/teachers','/classes','/memberships','/kiosk','/leads'];
const isUnder=(path:string,base:string)=>path===base||path.startsWith(base+'/');
export function workspaceRedirect(role:Journey|null,path:string,hasAccount:boolean,hasLearning:boolean,next?:string|null):string|null{
 if(staffPaths.some(p=>isUnder(path,p)))return role?`/${role}`:'/';
 if(!role)return null;
 const home=`/${role}`;
 // After sign-in or registration from an application link, return to that application instead of the dashboard.
 const application=(path==='/login'||path==='/register')?safeApplication(next??null):null;
 if(application)return workspaceRedirect(role,application,hasAccount,hasLearning)??application;
 if(['/','/student','/training','/careers','/login','/register'].includes(path)&&path!==home)return home;
 if(role==='careers'&&(['/portal','/academy','/join'].some(p=>isUnder(path,p))||/^\/site\/[^/]+\/apply\/course(?:\/|$)/.test(path)))return home;
 if(role!=='careers'&&/^\/site\/[^/]+\/apply\/teacher(?:\/|$)/.test(path))return home;
 if(hasAccount&&!hasLearning&&['/portal','/academy'].includes(path))return home;
 return null;
}
export function workspaceNavigation(role:Journey|null,hasAccount:boolean,hasLearning:boolean):string[][]{
 if(!role)return [['Home','/'],['Student','/student'],['YTTC training','/training'],['Teacher careers','/careers']];
 if(role==='careers')return [['Dashboard','/careers'],['Teaching jobs','/careers#opportunities'],...(hasAccount?[['My applications','/applications']]:[])];
 if(role==='student')return [
  ['Dashboard','/student'],
  ...(hasLearning?[['Book a class','/portal?section=book'],['My classes','/portal?section=classes'],['Fees & receipts','/portal?section=fees'],['Progress & rewards','/student#rewards'],['Attendance history','/portal?section=history']]:[]),
  ['Membership plans',hasAccount?'/student#pricing':'/portal?section=pricing'],
  ...(hasAccount&&hasLearning?[['Current studio plans','/portal?section=pricing']]:[]),
  ['Yoga courses','/student#opportunities'],
  ...(hasAccount?[['Payment history','/student#payment-history'],['My applications','/applications'],['Weekly schedule','/student#weekly-schedule']]:[]),
  ...(hasLearning?[['My learning','/academy']]:[]),
 ];
 return [
  ['Dashboard','/training'],
  ...(hasLearning?[['My learning','/academy'],['My classes','/portal?section=classes'],['Progress & rewards','/training#rewards'],['Fees & receipts','/portal?section=fees']]:[]),
  ['YTTC programs','/training#opportunities'],
  ...(hasAccount?[['My applications','/applications'],['Payments & receipts','/training#payment-history']]:[]),
 ];
}
