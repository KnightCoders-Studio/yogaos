/** Server-issued session audience, independent of browser origin and tenant headers. */
export function normalizeApiRoute(url:string){return url.split('?')[0].replace(/^\/v1(?=\/)/,'').replace(/\/$/,'');}
export function isAcademyRoute(route:string){return /^\/academy\/admissions(?:\/|$)/.test(route);}
export function portalRouteDecision(portal:string,route:string):'allow'|'forbidden'|'reauthenticate'{
 if(portal!=='ACADEMY'&&portal!=='MANAGEMENT')return 'reauthenticate';
 if(portal==='ACADEMY')return isAcademyRoute(route)||['/auth/me','/auth/logout'].includes(route)?'allow':'forbidden';
 return isAcademyRoute(route)?'forbidden':'allow';
}
export function managementOnboardingRoute(route:string,method:string,canCreateStudio:boolean){
 return ['/auth/me','/auth/logout','/organizations/members/accept-invite','/auth/switch-tenant'].includes(route)||(canCreateStudio&&route==='/organizations'&&['GET','POST'].includes(method));
}
