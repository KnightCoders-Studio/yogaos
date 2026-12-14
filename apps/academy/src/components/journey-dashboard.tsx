'use client';
import {useEffect,useState,useCallback,useRef} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {ArrowRight,BookOpen,CalendarDays,GraduationCap,Search,CheckCircle2,RefreshCw} from 'lucide-react';
import {useAuth} from '../context/auth-context';
import {instituteRequest,cardStyle,buttonStyle,secondaryStyle,inputStyle} from '../lib/institute-api';
import {getApiClient} from '@yogaos/api-client';
import {type Journey} from '../lib/journey';
import {CourseCheckout,type AdmissionInvoice} from './course-checkout';
import {AcademyPaymentHistory} from './academy-payment-history';
import {AcademyPricing} from './academy-pricing';
import {WeeklyMembershipCalendar,BookedWeekCalendar} from './weekly-membership-calendar';
import {LearningOverview} from './learning-overview';
import {StudentDashboardOverview} from './student-dashboard-overview';
import {JourneyNextStep} from './journey-next-step';
import type {StudentPortalDashboard} from '@yogaos/contracts';
type Offer={id:string;course:{name:string;kind:string;hours:number;durationDays:number;syllabus:string;feeMinor:number;imageUrl?:string|null;rel_categoryId?:{name:string};rel_instructorId?:{displayName:string}|null};batch:{name:string;deliveryMode:string;startDate:string;branch:{name:string}};closesAt:string;seats:number};
type Catalog={name:string;slug:string;currency:string;courses:Offer[];plans?:import('./academy-pricing').Plan[]};
type CourseApp={id:string;status:string;checkoutInvoice?:AdmissionInvoice|null;reviewNote?:string|null;feeMinor:number;offering:{id:string;course:{name:string;kind:string;hours:number};batch:{name:string};organization:{name:string;currency:string}}};
type Applications={courses:CourseApp[]};
const copy={student:{eyebrow:'STUDENT SPACE',title:'Your daily yoga practice',subtitle:'Book your classes, follow your schedule, track attendance and manage your learning.'},training:{eyebrow:'YOGA TEACHER TRAINING',title:'Your journey to becoming a yoga teacher',subtitle:'Explore published YTTC batches, track admission and access your training, assignments and certificates.'}};
const money=(n:number,currency='INR')=>new Intl.NumberFormat('en-IN',{style:'currency',currency}).format(n/100);
const stateLabel=(s:string)=>s.toLowerCase().replaceAll('_',' ').replace(/^./,x=>x.toUpperCase());
export function JourneyDashboard({mode}:{mode:Exclude<Journey,'careers'>}){
 const router=useRouter();const {user,token,isLoading}=useAuth();const [catalog,setCatalog]=useState<Catalog[]>([]),[apps,setApps]=useState<Applications|null>(null),[student,setStudent]=useState<StudentPortalDashboard|null>(null),[studentToken,setStudentToken]=useState<string|null>(null),[catalogError,setCatalogError]=useState(''),[applicationError,setApplicationError]=useState(''),[studentError,setStudentError]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(''),[query,setQuery]=useState(''),[hours,setHours]=useState('all');
 const [studios,setStudios]=useState<{id:string;organization:{name:string}}[]|null>(null);
 const loadCatalog=useCallback(async()=>{setLoading(true);setCatalogError('');setCatalog([]);try{setCatalog(await instituteRequest<Catalog[]>(token?'/academy/admissions/discover':'/public/admissions/discover',token))}catch(e){setCatalogError(e instanceof Error?e.message:'Unable to load courses')}finally{setLoading(false)}},[token]);
 const requestId=useRef(0);
 const loadApplications=useCallback(async()=>{const id=++requestId.current;setApplicationError('');setApps(null);if(!token)return;try{const result=await instituteRequest<Applications>('/academy/admissions/mine',token);if(requestId.current===id)setApps(result)}catch(e){if(requestId.current===id)setApplicationError(e instanceof Error?e.message:'Unable to load applications')}},[token]);
 useEffect(()=>{void loadCatalog();const refresh=()=>void loadCatalog();window.addEventListener('focus',refresh);return()=>window.removeEventListener('focus',refresh)},[mode,loadCatalog]);useEffect(()=>{void loadApplications();return()=>{requestId.current++}},[loadApplications]);
 useEffect(()=>{const sync=()=>setStudentToken(localStorage.getItem('yogaos_student_token'));sync();window.addEventListener('yogaos-student-auth-changed',sync);return()=>window.removeEventListener('yogaos-student-auth-changed',sync)},[]);
 useEffect(()=>{let alive=true;setStudent(null);setStudentError('');const refresh=()=>{if(!studentToken)return;getApiClient().getStudentPortalDashboard(studentToken).then(d=>{if(!alive)return;if(d.academyJourney&&d.academyJourney!==mode){localStorage.removeItem('yogaos_student_token');localStorage.removeItem('yogaos_student_profile');window.dispatchEvent(new Event('yogaos-student-auth-changed'));setStudentError('Open a learning record for this account type.');return;}setStudent(d);setStudentError('')}).catch(e=>{if(!alive)return;setStudentError(e.message||'Student session unavailable.');if([401,403].includes(e.status)&&localStorage.getItem('yogaos_student_token')===studentToken){localStorage.removeItem('yogaos_student_token');localStorage.removeItem('yogaos_student_profile');window.dispatchEvent(new Event('yogaos-student-auth-changed'))}})};refresh();window.addEventListener('focus',refresh);return()=>{alive=false;window.removeEventListener('focus',refresh)}},[studentToken,mode]);
 async function openEnrollment(id:string,destination:string){setBusy(id);setApplicationError('');try{const res=await instituteRequest<{token:string}>(`/academy/admissions/course/${id}/portal`,token,null,'POST');const previous=localStorage.getItem('yogaos_student_token');if(previous)await getApiClient().logoutStudentPortal(previous).catch(()=>{});localStorage.setItem('yogaos_student_token',res.token);localStorage.removeItem('yogaos_student_profile');window.dispatchEvent(new Event('yogaos-student-auth-changed'));router.push(destination)}catch(e){setApplicationError(e instanceof Error?e.message:'Unable to activate learning access')}finally{setBusy('')}}
 const matchingApps=(apps?.courses||[]).filter(a=>mode==='student'?a.offering.course.kind==='GENERAL':a.offering.course.kind==='YTTC');const confirmed=matchingApps.filter(a=>a.status==='CONFIRMED');
 const autoEnrollment=confirmed.length===1?confirmed[0].id:null;
 useEffect(()=>{
  if(!token)return;
  let alive=true;
  async function loadStudio() {
   const rows=mode==='student'
    ? await instituteRequest<{id:string;organization:{name:string}}[]>('/academy/admissions/studios',token)
    : [];
   if(!alive)return;
   setStudios(rows);
   const path=rows.length===1? `/studios/${rows[0].id}/portal`
    : rows.length===0&&autoEnrollment? `/course/${autoEnrollment}/portal` : null;
   if(!path||localStorage.getItem('yogaos_student_token'))return;
   const result=await instituteRequest<{token:string}>(`/academy/admissions${path}`,token,null,'POST');
   if(alive&&!localStorage.getItem('yogaos_student_token')){
    localStorage.setItem('yogaos_student_token',result.token);
    window.dispatchEvent(new Event('yogaos-student-auth-changed'));
   }
  }
  void loadStudio().catch(e=>{if(alive)setStudentError(e instanceof Error?e.message:'Could not open your studio')});
  return()=>{alive=false}
 },[mode,token,autoEnrollment]);
 async function switchStudio(id:string){
  setBusy(id);setStudentError('');
  try{
   const result=await instituteRequest<{token:string}>(`/academy/admissions/studios/${id}/portal`,token,null,'POST');
   const previous=localStorage.getItem('yogaos_student_token');
   if(previous)await getApiClient().logoutStudentPortal(previous).catch(()=>{});
   localStorage.setItem('yogaos_student_token',result.token);
   window.dispatchEvent(new Event('yogaos-student-auth-changed'));
  }catch(e){setStudentError(e instanceof Error?e.message:'Could not switch studio')}finally{setBusy('')}
 }
 const offers=catalog.flatMap(org=>org.courses.map(o=>({org,o}))).filter(({org,o})=>(mode==='student'?o.course.kind==='GENERAL':o.course.kind==='YTTC')&&(hours==='all'||o.course.hours===Number(hours))&&`${org.name} ${o.course.name} ${o.batch.name} ${o.batch.branch.name}`.toLowerCase().includes(query.toLowerCase()));
 const who=user?.fullName||student?.student.fullName;
 const appliedOffers=new Set((apps?.courses||[]).map(a=>a.offering.id));
 return <div className="mx-auto max-w-7xl space-y-8 pb-12">
 <section className={`relative overflow-hidden rounded-[2rem] bg-emerald-950 px-6 text-white sm:px-10 ${who?'py-6 sm:py-8':'py-9 sm:py-14'}`}><div className="absolute -right-16 -top-20 h-72 w-72 rounded-full border border-emerald-600/30"/><div className="relative"><p className="text-xs font-semibold tracking-[.25em] text-emerald-200">{copy[mode].eyebrow}</p><p className="mt-4 text-sm text-emerald-200">{who?`Welcome, ${who}`:'Explore your options'}</p><h1 className={`mt-2 max-w-3xl font-serif ${who?'text-3xl sm:text-4xl':'text-3xl sm:text-5xl'}`}>{who?(mode==='student'?'Student dashboard':'Training dashboard'):copy[mode].title}</h1><p className="mt-4 max-w-2xl text-sm leading-relaxed text-emerald-100 sm:text-base">{copy[mode].subtitle}</p><div className="mt-6 flex flex-wrap gap-3">{!isLoading&&!user&&!student?<><Link className="rounded-xl bg-white px-5 py-3 text-sm font-semibold text-emerald-950" href={`/login?mode=${mode}`}>Sign in</Link><Link className="rounded-xl border border-emerald-400 px-5 py-3 text-sm" href={`/register?mode=${mode}`}>Create account</Link></>:null}{mode==='student'&&!student&&!user&&<Link href="/login?mode=student&method=mobile" className="rounded-xl border border-emerald-400 px-5 py-3 text-sm">Existing studio student? Mobile / PIN</Link>}</div></div></section>
 <JourneyNextStep mode={mode} signedIn={!!user||!!student} hasLearning={!!student} applications={apps?.courses.filter(a=>mode==='student'?a.offering.course.kind==='GENERAL':a.offering.course.kind==='YTTC')??null} loading={!!user&&!apps&&!applicationError} busy={!!busy} onOpen={id=>void openEnrollment(id,`/${mode}`)}/>
 {mode==='student'&&(user||student)&&<StudentDashboardOverview dashboard={student} user={user} noStudio={studios?.length===0&&!!apps&&!confirmed.length&&!studentToken}/>}
 {mode==='student'&&user&&studios&&studios.length>1&&<section aria-label="Linked studios" className={cardStyle}>
  <h2 className="text-lg font-semibold">My studios</h2>
  <p className="mt-1 text-sm text-stone-500">Choose a studio to open its classes and attendance.</p>
  <div className="mt-3 flex flex-wrap gap-2">{studios.map(s=><button type="button" key={s.id} className={s.id===student?.student.id?buttonStyle:secondaryStyle} aria-pressed={s.id===student?.student.id} disabled={!!busy} onClick={()=>void switchStudio(s.id)}>{busy===s.id?'Opening…':s.organization.name}</button>)}</div>
 </section>}
 {mode==='training'&&(user||student)&&<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[
  {label:'YTTC batches',value:loading||catalogError?'—':catalog.reduce((n,o)=>n+o.courses.filter(c=>c.course.kind==='YTTC'&&c.seats>0).length,0),Icon:GraduationCap},
  {label:'Confirmed admissions',value:user&&apps?confirmed.length:'—',Icon:CheckCircle2},
  {label:'Course applications',value:apps?matchingApps.length:'—',Icon:BookOpen},
  {label:'Upcoming booked classes',value:student?student.upcomingBookings.length:'—',Icon:CalendarDays}
 ].map(({label,value,Icon})=><article className={cardStyle} key={label}><Icon size={22} className="mb-3 text-emerald-600"/><p className="text-xs text-stone-500">{label}</p><p className="mt-2 text-3xl font-semibold">{value}</p></article>)}</div>}
 {mode==='training'&&student&&studentToken&&<LearningOverview key={studentToken} mode={mode} student={student} token={studentToken}/>}

 {mode==='student'&&user&&token&&<WeeklyMembershipCalendar key={`calendar-${token}`} token={token} onConnect={async(t,destination)=>{const previous=localStorage.getItem('yogaos_student_token');if(previous&&previous!==t)await getApiClient().logoutStudentPortal(previous).catch(()=>{});localStorage.setItem('yogaos_student_token',t);localStorage.removeItem('yogaos_student_profile');window.dispatchEvent(new Event('yogaos-student-auth-changed'));router.push(destination)}}/>}
 {student&&<BookedWeekCalendar dashboard={student} onOpen={()=>router.push('/portal?section=classes')}/>}
 {user&&token&&<AcademyPaymentHistory key={`payments-${token}`} token={token}/>}
 {mode==='student'&&student&&studentToken&&<LearningOverview key={studentToken} mode={mode} student={student} token={studentToken}/>}
 {studentToken&&!student&&!studentError&&<p role="status" className={cardStyle}>Loading your learning workspace…</p>}
 {user&&!studentToken&&apps&&<div className={cardStyle}><h2 className="font-semibold">{confirmed.length?'Choose your enrolled course':'Start your learning journey'}</h2><p className="mt-2 text-sm text-stone-500">{confirmed.length?'Open a confirmed admission below to connect your studio and view classes, attendance and academic progress.':'Your personal learning analytics become available once your institute confirms your enrollment. Browse the published courses below.'}</p></div>}
 {studentError&&<p className="rounded-lg border border-amber-300 p-3 text-sm">{studentError} <Link href={`/login?mode=${mode}${user?'':'&method=mobile'}`} className="underline">Sign in again</Link></p>}
 {user&&<section id="my-applications" className="space-y-4 scroll-mt-36"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-serif text-2xl">My admissions</h2><button className={secondaryStyle} onClick={()=>void loadApplications()}><RefreshCw size={14} className="mr-2"/>Refresh</button></div>{applicationError&&<p role="alert" className="text-sm text-red-600">{applicationError}</p>}{!apps?<p>{applicationError?'Application data unavailable. Refresh to retry.':'Loading applications…'}</p>:<><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{[['Applications',matchingApps.length],['Awaiting review',matchingApps.filter(a=>['SUBMITTED','UNDER_REVIEW','WAITLISTED'].includes(a.status)).length],['Approved / active',confirmed.length]].map(([label,v])=><div className={cardStyle} key={label}><p className="text-xs text-stone-500">{label}</p><p className="mt-2 text-2xl font-bold">{v}</p></div>)}</div>{matchingApps.map(a=><article className={cardStyle} key={a.id}><div className="flex flex-wrap justify-between gap-3"><div><h3 className="text-lg font-semibold">{a.offering.course.name}</h3><p className="mt-1 text-sm text-stone-500">{a.offering.organization.name} · {a.offering.batch.name}</p></div><span className="self-start rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-900">{stateLabel(a.status)}</span></div>{a.reviewNote&&<p className="mt-3 text-sm">{a.reviewNote}</p>}{a.status==='APPROVED'&&<CourseCheckout id={a.id} feeMinor={a.feeMinor} currency={a.offering.organization.currency} invoice={a.checkoutInvoice} token={token}/>}{a.status==='CONFIRMED'&&<div className="mt-4 flex flex-wrap gap-2"><button disabled={!!busy} className={buttonStyle} onClick={()=>void openEnrollment(a.id,`/${mode}`)}>{busy===a.id?'Opening…':mode==='student'?'Open student dashboard':'Open training dashboard'}</button><button disabled={!!busy} className={secondaryStyle} onClick={()=>void openEnrollment(a.id,'/portal?section=book')}>Attend / book classes</button><button disabled={!!busy} className={secondaryStyle} onClick={()=>void openEnrollment(a.id,'/portal?section=fees')}>Fees & receipts</button></div>}</article>)}{!matchingApps.length&&<p className="text-sm text-stone-500">No applications yet. Choose a published course below.</p>}</>}</section>}
 {mode==='student'&&<AcademyPricing catalog={catalog} token={token} user={user} studentToken={studentToken} onConnect={async(t,destination)=>{const previous=localStorage.getItem('yogaos_student_token');if(previous&&previous!==t)await getApiClient().logoutStudentPortal(previous).catch(()=>{});localStorage.setItem('yogaos_student_token',t);window.dispatchEvent(new Event('yogaos-student-auth-changed'));router.push(destination)}}/>}
 <section id="opportunities" className="space-y-5 scroll-mt-28"><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-widest text-emerald-600">Applications open</p><h2 className="mt-2 font-serif text-3xl">{mode==='training'?'Open YTTC programs':'Available yoga courses'}</h2></div><button className={secondaryStyle} onClick={()=>void loadCatalog()}><RefreshCw size={14} className="mr-2"/>Refresh</button></div><div className="flex flex-wrap gap-3"><label className="relative min-w-0 basis-full flex-1 sm:basis-auto"><Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-500"/><input aria-label="Search courses and institutes" className={`${inputStyle} pl-9`} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search courses, institutes or locations"/></label>{mode!=='student'&&<select aria-label="Filter YTTC hours" value={hours} onChange={e=>setHours(e.target.value)} className={`${inputStyle} sm:w-48`}><option value="all">All training hours</option>{[50,100,200,300,500].map(h=><option key={h} value={h}>{h} hours</option>)}</select>}</div>{catalogError&&<p role="alert" className="text-sm text-red-600">{catalogError}</p>}{loading?<p>Loading published opportunities…</p>:catalogError?<p className="text-sm text-stone-500">Listings unavailable. Refresh to retry.</p>:<><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{offers.map(({org,o})=><article className={`${cardStyle} flex flex-col gap-3`} key={o.id}>{o.course.imageUrl?<img className="h-36 w-full rounded-xl object-cover" src={o.course.imageUrl} alt={o.course.name}/>:<div className="flex h-24 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">{mode==='student'?<BookOpen size={36}/>:<GraduationCap size={36}/>}</div>}<p className="text-xs font-semibold uppercase tracking-wider text-emerald-600">{org.name} · {o.course.rel_categoryId?.name|| (mode==='training'?'Teacher training':'Yoga course')}</p><h3 className="font-serif text-xl">{o.course.name}</h3><p className="text-sm text-stone-500">{o.batch.name} · {o.batch.branch.name} · {o.batch.deliveryMode}</p><div className="grid grid-cols-2 gap-2 rounded-lg bg-stone-100 p-3 text-xs dark:bg-stone-800"><span><strong>{o.course.hours} hrs</strong><br/>Training hours</span><span><strong>{o.course.durationDays} days</strong><br/>Duration</span><span>Starts {new Date(o.batch.startDate).toLocaleDateString('en-IN')}</span><span>Apply by {new Date(o.closesAt).toLocaleDateString('en-IN')}</span></div>{o.course.rel_instructorId&&<p className="text-sm">Instructor: {o.course.rel_instructorId.displayName}</p>}<p className="line-clamp-3 whitespace-pre-line text-sm text-stone-600 dark:text-stone-300">{o.course.syllabus}</p><div className="mt-auto flex justify-between border-t pt-3 text-sm"><div><p className="text-xs text-stone-500">Course fee · before applicable tax</p><strong className="text-xl">{o.course.feeMinor===0?'Free':money(o.course.feeMinor,org.currency)}</strong></div><span>{o.seats} seats</span></div>{appliedOffers.has(o.id)?<Link className={secondaryStyle} href="/applications">View existing application</Link>:o.seats>0?<Link className={buttonStyle} href={`/site/${org.slug}/apply/course/${o.id}`}>View course & apply <ArrowRight size={15} className="ml-2"/></Link>:<span className="text-sm text-stone-500">Fully booked</span>}</article>)}</div>{!offers.length&&<div className={cardStyle}>No matching published courses. Check back when an institute opens admissions.</div>}</>}</section></div>
}
