import { getApiClient } from '@yogaos/api-client';
export async function instituteRequest<T>(path:string,token?:string|null,tenant?:string|null,method='GET',body?:unknown):Promise<T>{
 const headers=new Headers();if(token)headers.set('Authorization',`Bearer ${token}`);if(tenant)headers.set('X-Tenant-ID',tenant);if(body!==undefined)headers.set('Content-Type','application/json');
 const response=await fetch(`${getApiClient().getBaseUrl()}${path}`,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'omit'});
 const json=await response.json().catch(()=>({}));if(!response.ok)throw new Error(json?.error?.message||json?.message||`Request failed (${response.status})`);return json.data as T;
}
export const inputStyle='w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-emerald-500';
export const cardStyle='rounded-2xl border border-stone-200 bg-white p-4 sm:p-6 shadow-sm dark:border-stone-800 dark:bg-stone-900';
export const buttonStyle='inline-flex items-center justify-center rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50';
export const secondaryStyle='inline-flex items-center justify-center rounded-lg border border-stone-300 px-3 py-2 text-sm font-medium hover:bg-stone-100 dark:border-stone-700 dark:hover:bg-stone-800 disabled:opacity-50';
export function exportCsv(name:string,columns:string[],rows:Record<string,unknown>[]){
 const cell=(v:unknown)=>{let s=String(v??'');if(/^[\s\uFEFF]*[=+\-@\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
 const csv='\uFEFF'+[columns.map(cell).join(','),...rows.map(r=>columns.map(k=>cell(r[k])).join(','))].join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`${name}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
