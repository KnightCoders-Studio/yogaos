'use client';
import { Loader } from '@yogaos/ui';
import {useEffect,useState} from 'react';
import {getApiClient} from '@yogaos/api-client';
import type {PublicStudioWebsitePayload} from '@yogaos/contracts';
import {StudioLanding} from '../components/studio-landing';
export default function Home(){
 const [publishedSite,setPublishedSite]=useState<PublicStudioWebsitePayload|null>(null);
 const [publishedChecked,setPublishedChecked]=useState(false);
 useEffect(()=>{
  getApiClient().getLatestPublishedWebsite()
   .then((data)=>{setPublishedSite(data);if(typeof document!=='undefined'){document.title=data.config.seo.title||data.config.branding.studioName;}})
   .catch(()=>setPublishedSite(null))
   .finally(()=>setPublishedChecked(true));
 },[]);
 if(!publishedChecked){return <Loader page />;}
 if(publishedSite)return <StudioLanding site={publishedSite}/>;
 return <StudioLanding/>;
}
