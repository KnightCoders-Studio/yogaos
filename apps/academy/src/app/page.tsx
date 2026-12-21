'use client';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useEffect,useState} from 'react';
import {ArrowRight,Flower2,GraduationCap,Briefcase,Heart,MapPin} from 'lucide-react';
import {getApiClient} from '@yogaos/api-client';
import type {PublicStudioWebsitePayload} from '@yogaos/contracts';
import {StudioWebsiteRenderer} from '@yogaos/ui';
import {HomeHero} from '../components/home-hero';
import {instituteRequest} from '../lib/institute-api';
import {useAuth} from '../context/auth-context';
type Org={slug:string;name:string;openCourses:number;vacancies:number};
type Preview={slug:string;name:string;currency:string;courses:{id:string;course:{name:string;kind:string;hours:number;feeMinor:number};batch:{name:string;startDate:string;branch:{name:string}};seats:number}[];vacancies:{id:string;title:string;employmentType?:string|null;branch?:{name:string}}[]};
const paths=[{mode:'student',label:'Yoga practice',title:'Find your balance.',description:'Discover classes, build a consistent practice and follow your personal progress.',icon:Heart,features:'Classes · Memberships · Attendance'},{mode:'training',label:'Teacher training',title:'Deepen your knowledge.',description:'Explore YTTC programs, learn from instructors and track every step of your training.',icon:GraduationCap,features:'YTTC · Study materials · Certification'},{mode:'careers',label:'Teacher careers',title:'Teach with purpose.',description:'Discover teaching vacancies from institutes and apply for the opportunities that fit you.',icon:Briefcase,features:'Vacancies · Applications · Instructor hiring'}] as const;
export default function Home(){
 const router=useRouter();
 const {user}=useAuth();const [hasStudent,setHasStudent]=useState(false);const [orgs,setOrgs]=useState<Org[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const [publishedSite,setPublishedSite]=useState<PublicStudioWebsitePayload|null>(null);
 const [publishedChecked,setPublishedChecked]=useState(false);
 const [previews,setPreviews]=useState<Preview[]>([]),[previewError,setPreviewError]=useState(''),[previewLoading,setPreviewLoading]=useState(true);
 const loadPreviews=()=>{setPreviewLoading(true);setPreviewError('');instituteRequest<Preview[]>('/public/admissions/discover').then(setPreviews).catch(e=>setPreviewError(e.message)).finally(()=>setPreviewLoading(false))};
 const load=()=>{setLoading(true);setError('');instituteRequest<Org[]>('/public/admissions/institutes').then(setOrgs).catch(e=>setError(e.message)).finally(()=>setLoading(false))};
 useEffect(()=>{
  getApiClient().getLatestPublishedWebsite()
   .then((data)=>{setPublishedSite(data);if(typeof document!=='undefined'){const home=data.config.pages.find((p)=>p.slug==='home');document.title=home?.seoTitle||data.config.seo.title||data.config.branding.studioName;}})
   .catch(()=>setPublishedSite(null))
   .finally(()=>setPublishedChecked(true));
  load();loadPreviews();setHasStudent(!!localStorage.getItem('yogaos_student_token'));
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
 const featured=previews.flatMap(org=>org.courses.filter(c=>c.seats>0).map(c=>({org,c}))).slice(0,3);const jobs=previews.flatMap(org=>org.vacancies.map(v=>({org,v}))).slice(0,3);
 const dashboardHref=user?.academyJourney?`/${user.academyJourney}`:hasStudent?'/student':'/login';
 return <div className="academy-landing mx-auto max-w-7xl space-y-16 pb-12 sm:space-y-24">
 <HomeHero dashboardHref={dashboardHref} hasAccount={!!user||hasStudent}/>
 <section id="journeys" className="scroll-mt-24"><div className="mb-8 text-center"><p className="text-xs font-semibold uppercase tracking-[.25em] text-emerald-700 dark:text-emerald-300">Three ways to grow</p><h2 className="mt-3 font-serif text-4xl sm:text-5xl">Choose your journey</h2><p className="mt-3 text-stone-500 dark:text-stone-400">Your own workspace, tailored to what you want to achieve.</p></div><div className="grid gap-5 md:grid-cols-3">{paths.map((p,i)=><article key={p.mode} className="flex flex-col rounded-[1.6rem] border border-stone-200 bg-[#faf9f5] p-6 dark:border-stone-800 dark:bg-stone-900 sm:p-8"><div className={`mb-8 flex h-16 w-16 items-center justify-center rounded-2xl ${i===0?'bg-[#dfe9d9]':i===1?'bg-[#eee2ca]':'bg-[#e0e6e6]'} text-[#294a3c]`}><p.icon size={30}/></div><p className="text-xs font-semibold uppercase tracking-widest text-emerald-700 dark:text-emerald-300">{p.label}</p><h3 className="mt-3 font-serif text-3xl">{p.title}</h3><p className="mt-3 flex-1 text-sm leading-7 text-stone-600 dark:text-stone-300">{p.description}</p><p className="mt-5 text-xs text-stone-500">{p.features}</p><Link href={`/${p.mode}`} className="mt-6 flex items-center justify-between rounded-xl bg-emerald-900 px-4 py-3 text-sm font-semibold text-white">Explore {p.label.toLowerCase()} <ArrowRight size={16}/></Link><div className="mt-3 flex justify-between text-sm"><Link className="underline underline-offset-4" href={`/login?mode=${p.mode}`}>Sign in</Link><Link className="underline underline-offset-4" href={`/register?mode=${p.mode}`}>Register</Link></div></article>)}</div></section>
 <section className="space-y-7"><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-widest text-emerald-700 dark:text-emerald-300">Now accepting applications</p><h2 className="mt-2 font-serif text-4xl">Open courses &amp; careers</h2><p className="mt-2 text-sm text-stone-500">Live listings published by participating institutes.</p></div><button className="rounded-full border px-4 py-2 text-sm" onClick={loadPreviews}>Refresh</button></div>{previewLoading?<p role="status">Loading open opportunities…</p>:previewError?<p role="alert" className="text-sm text-red-600">{previewError}</p>:<><div className="grid gap-4 md:grid-cols-3">{featured.map(({org,c})=><article key={c.id} className="flex flex-col rounded-2xl border bg-white p-6 dark:border-stone-800 dark:bg-stone-900"><p className="text-xs uppercase tracking-wider text-emerald-700 dark:text-emerald-300">{c.course.kind==='YTTC'?'Teacher training':'Yoga course'} · {c.course.hours} hours</p><h3 className="mt-3 font-serif text-2xl">{c.course.name}</h3><p className="mt-2 flex-1 text-sm text-stone-500">{org.name} · {c.batch.branch.name} · {c.batch.name}</p><p className="mt-4 text-sm font-semibold">{new Intl.NumberFormat('en-IN',{style:'currency',currency:org.currency}).format(c.course.feeMinor/100)} · {c.seats} seats</p><Link className="mt-4 flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300" href={`/site/${org.slug}/apply/course/${c.id}`}>Course admission <ArrowRight size={16}/></Link></article>)}</div>{!featured.length&&<p className="rounded-xl border border-dashed p-5 text-sm text-stone-500">No open course batches with available seats.</p>}<div className="grid gap-4 md:grid-cols-3">{jobs.map(({org,v})=><article key={v.id} className="rounded-2xl bg-[#e8ede4] p-6 text-emerald-950 dark:bg-[#19382b] dark:text-emerald-100"><Briefcase size={23}/><h3 className="mt-3 text-lg font-semibold">{v.title}</h3><p className="mt-2 text-sm opacity-80">{org.name}{v.branch?.name?` · ${v.branch.name}`:''}</p><p className="mt-2 text-xs opacity-80">{v.employmentType?.replaceAll('_',' ')||'Employment type not specified'}</p><Link className="mt-5 inline-flex items-center gap-2 text-sm font-semibold underline underline-offset-4" href={`/site/${org.slug}/apply/teacher/${v.id}`}>View opportunity <ArrowRight size={16}/></Link></article>)}</div>{!jobs.length&&<p className="rounded-xl border border-dashed p-5 text-sm text-stone-500">No teaching positions are open at the moment.</p>}</>}<div className="flex flex-wrap gap-3 text-sm"><Link className="rounded-full border px-4 py-2" href="/student">All yoga courses</Link><Link className="rounded-full border px-4 py-2" href="/training">All YTTC programs</Link><Link className="rounded-full border px-4 py-2" href="/careers">All career opportunities</Link></div></section>
 <section id="institutes" className="scroll-mt-24"><div className="mb-7 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs uppercase tracking-widest text-emerald-700 dark:text-emerald-300">Explore the network</p><h2 className="mt-2 font-serif text-4xl">Discover institutes</h2><p className="mt-2 text-sm text-stone-500">Browse real published courses and teaching opportunities.</p></div><button onClick={load} className="rounded-full border px-4 py-2 text-sm">Refresh listings</button></div>{loading?<p role="status">Loading institutes…</p>:error?<p role="alert" className="rounded-xl border border-red-300 p-4 text-red-700 dark:text-red-300">{error}</p>:orgs.length?<div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{orgs.map(o=><Link key={o.slug} href={`/site/${o.slug}`} className="rounded-2xl border p-6 hover:border-emerald-500 dark:border-stone-800"><MapPin className="mb-4 text-emerald-600"/><h3 className="font-serif text-2xl">{o.name}</h3><p className="mt-3 text-sm text-stone-500">{o.openCourses} published batches · {o.vacancies} open positions</p><p className="mt-5 flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">Explore institute <ArrowRight size={15}/></p></Link>)}</div>:<div className="rounded-2xl border border-dashed p-8 text-center text-stone-500">No institutes have published opportunities yet. Check back soon.</div>}</section>
 <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-stone-200 pt-7 text-sm text-stone-500 dark:border-stone-800"><span className="flex items-center gap-2 font-serif text-lg"><Flower2 size={20}/> YogaOS Academy</span><span>Practice with intention. Learn with purpose.</span><Link href="/login" className="underline">Your account</Link></footer></div>
}
