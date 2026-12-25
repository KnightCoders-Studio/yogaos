/** Server-issued session audience, independent of browser origin and tenant headers. */
export function normalizeApiRoute(url:string){return url.split('?')[0].replace(/^\/v1(?=\/)/,'').replace(/\/$/,'');}
export function isAcademyRoute(route:string){return /^\/academy\/admissions(?:\/|$)/.test(route);}
export function portalRouteDecision(portal:string,route:string):'allow'|'forbidden'|'reauthenticate'{
 if(portal!=='ACADEMY'&&portal!=='MANAGEMENT')return 'reauthenticate';
 if(portal==='ACADEMY')return isAcademyRoute(route)||['/auth/me','/auth/logout'].includes(route)?'allow':'forbidden';
 return isAcademyRoute(route)?'forbidden':'allow';
}
/** Routes open to a management session without a studio membership. */
export function studioFreeRoute(route:string,isSuperAdmin:boolean){
 return ['/auth/me','/auth/logout','/auth/switch-tenant'].includes(route)||(isSuperAdmin&&/^\/superadmin(?:\/|$)/.test(route));
}
