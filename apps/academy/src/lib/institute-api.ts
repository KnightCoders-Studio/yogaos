import { getApiClient } from '@yogaos/api-client';
export async function instituteRequest<T>(path:string,token?:string|null,tenant?:string|null,method='GET',body?:unknown):Promise<T>{
 const headers=new Headers();if(token)headers.set('Authorization',`Bearer ${token}`);if(tenant)headers.set('X-Tenant-ID',tenant);if(body!==undefined)headers.set('Content-Type','application/json');
 const response=await fetch(`${getApiClient().getBaseUrl()}${path}`,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'omit'});
 const json=await response.json().catch(()=>({}));if(!response.ok)throw new Error(json?.error?.message||json?.message||`Request failed (${response.status})`);return json.data as T;
}
export const inputStyle='w-full min-h-[40px] rounded-xl border border-stone-300/90 bg-white px-3.5 py-2 text-sm text-stone-900 placeholder:text-stone-400 transition-all duration-150 focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/25 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100';
export const cardStyle='rounded-2xl border border-stone-200/90 bg-white p-5 sm:p-6 shadow-xs transition-all duration-200 dark:border-stone-800 dark:bg-stone-900/95';
export const buttonStyle='inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-all duration-150 hover:bg-emerald-800 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 disabled:opacity-50 disabled:pointer-events-none';
export const secondaryStyle='inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-stone-300/90 bg-white/80 px-3.5 py-2 text-sm font-medium text-stone-800 transition-all duration-150 hover:bg-stone-50 hover:border-stone-400 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 dark:border-stone-700 dark:bg-stone-900/60 dark:text-stone-200 dark:hover:bg-stone-800 disabled:opacity-50 disabled:pointer-events-none';
export function exportCsv(name:string,columns:string[],rows:Record<string,unknown>[]){
 const cell=(v:unknown)=>{let s=String(v??'');if(/^[\s\uFEFF]*[=+\-@\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
 const csv='\uFEFF'+[columns.map(cell).join(','),...rows.map(r=>columns.map(k=>cell(r[k])).join(','))].join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`${name}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
