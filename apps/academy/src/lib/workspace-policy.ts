import {type Journey,safeApplication} from './journey';
const staffPaths=['/instructor','/teaching','/live','/asana-library','/bookings','/conductor','/media-library','/sequences','/accept-invite','/dashboard','/institute','/admissions','/settings','/billing','/payroll','/students','/teachers','/classes','/memberships','/kiosk','/leads'];
const isUnder=(path:string,base:string)=>path===base||path.startsWith(base+'/');
/** Student pages that show the phone's bottom bar. */
export const hasPhoneBar=(path:string)=>['/student','/training','/chats','/shop','/payments','/profile','/leaderboard','/applications'].some(p=>isUnder(path,p));
export function workspaceRedirect(role:Journey|null,path:string,hasAccount:boolean,hasLearning:boolean,next?:string|null):string|null{
 if(staffPaths.some(p=>isUnder(path,p)))return role?`/${role}`:'/';
 // Dashboards are for students the studio has enrolled: signed-out visitors go to the login page.
 if(!role)return ['/student','/training','/careers','/applications','/chats','/shop','/payments','/profile','/leaderboard'].some(p=>isUnder(path,p))?'/login':null;
 const home=`/${role}`;
 // After sign-in from an application or a shop product, continue there instead of the dashboard.
 const application=path==='/login'?safeApplication(next??null):null;
 if(application)return workspaceRedirect(role,application,hasAccount,hasLearning)??application;
 // The public website (/) stays open to signed-in students; only the other dashboards redirect home.
 if(['/student','/training','/careers'].includes(path)&&path!==home)return home;
 if(role==='careers'&&(['/payments','/profile','/leaderboard'].some(p=>isUnder(path,p))||isUnder(path,'/join')||/^\/site\/[^/]+\/apply\/course(?:\/|$)/.test(path)))return home;
 if(role!=='careers'&&/^\/site\/[^/]+\/apply\/teacher(?:\/|$)/.test(path))return home;
 return null;
}
export function workspaceNavigation(role:Journey|null,hasAccount:boolean,hasLearning:boolean):string[][]{
 if(!role)return [['Home','/'],['Student','/student'],['YTTC training','/training'],['Teacher careers','/careers']];
 if(role==='careers')return [['Dashboard','/careers'],['Teaching jobs','/careers#opportunities'],...(hasAccount?[['My applications','/applications']]:[])];
 if(role==='student')return [
  ['Dashboard','/student'],
  ['Chats','/chats'],
  ...(hasLearning?[['Leaderboard','/leaderboard'],['My classes','/student#booked-week'],['Learning & courses','/student#learning'],['Progress & rewards','/student#rewards'],['Shop','/student#v2-shop']]:[]),
  ['Yoga courses','/student#opportunities'],
  ...(hasAccount?[['Payment history','/student#payment-history'],['My applications','/applications']]:[]),
 ];
 return [
  ['Dashboard','/training'],
  ['Chats','/chats'],
  ...(hasLearning?[['Leaderboard','/leaderboard'],['My learning','/training#learning'],['My classes','/training#booked-week'],['Progress & rewards','/training#rewards'],['Shop','/shop']]:[]),
  hasLearning&&!hasAccount?['YTTC courses','/training#yttc-courses']:['YTTC programs','/training#opportunities'],
  ...(hasAccount?[['My applications','/applications']]:[]),
  ...(hasAccount||hasLearning?[['Payments & receipts','/training#payment-history']]:[]),
 ];
}
