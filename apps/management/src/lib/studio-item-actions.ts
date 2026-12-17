export async function confirmStudioDelete(title:string,remove:()=>Promise<void>,confirm:(message:string)=>boolean){
 if(!confirm(`Delete "${title}"? This will remove this item from the library.`))return false;
 await remove();return true;
}
