'use client';
import {useRouter} from 'next/navigation';
import {useEffect,useState} from 'react';
import {getApiClient} from '@yogaos/api-client';
import type {PublicStudioWebsitePayload} from '@yogaos/contracts';
import {StudioWebsiteRenderer} from '@yogaos/ui';
import {StudioLanding} from '../components/studio-landing';
export default function Home(){
 const router=useRouter();
 const [publishedSite,setPublishedSite]=useState<PublicStudioWebsitePayload|null>(null);
 const [publishedChecked,setPublishedChecked]=useState(false);
 useEffect(()=>{
  getApiClient().getLatestPublishedWebsite()
   .then((data)=>{setPublishedSite(data);if(typeof document!=='undefined'){const home=data.config.pages.find((p)=>p.slug==='home');document.title=home?.seoTitle||data.config.seo.title||data.config.branding.studioName;}})
   .catch(()=>setPublishedSite(null))
   .finally(()=>setPublishedChecked(true));
 },[]);
 if(!publishedChecked){return <div className="mx-auto max-w-6xl px-4 py-12 space-y-6"><div className="yoga-skeleton h-64 w-full rounded-3xl"/><div className="grid grid-cols-1 gap-5 md:grid-cols-3"><div className="yoga-skeleton h-44 rounded-2xl"/><div className="yoga-skeleton h-44 rounded-2xl"/><div className="yoga-skeleton h-44 rounded-2xl"/></div></div>;}
 if(publishedSite){
  const homePage=publishedSite.config.pages.find((p)=>p.slug==='home')??publishedSite.config.pages[0];
  if(homePage){
   return <StudioWebsiteRenderer
    slug={publishedSite.studio.slug}
    config={publishedSite.config}
    page={homePage}
    batches={publishedSite.batches}
    teachers={publishedSite.teachers}
    branches={publishedSite.branches}
    onNavigate={(href)=>router.push(href)}
    onSubmitInquiry={async(body)=>{const res=await getApiClient().submitPublicWebsiteInquiry(publishedSite.studio.slug,body);return {message:res.message};}}
   />;
  }
 }
 return <StudioLanding/>;
}
