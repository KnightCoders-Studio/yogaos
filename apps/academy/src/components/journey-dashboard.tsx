'use client';
import { signInStorage } from '../lib/owner-view';
import {useEffect,useState,useCallback,useRef} from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import {useRouter} from 'next/navigation';
import {ArrowRight,BookOpen,CalendarDays,GraduationCap,Search,CheckCircle2,RefreshCw,Trophy} from 'lucide-react';
import {useAuth} from '../context/auth-context';
import {ShopPanel} from './shop-panel';
import {StudentClassesPanel} from './student-classes-panel';
import {instituteRequest,cardStyle,buttonStyle,secondaryStyle,inputStyle} from '../lib/institute-api';
import {getApiClient} from '@yogaos/api-client';
import {type Journey} from '../lib/journey';
import {workspaceNavigation} from '../lib/workspace-policy';
import {CourseCheckout,type AdmissionInvoice} from './course-checkout';
import {AcademyPaymentHistory} from './academy-payment-history';
import {PortalPaymentHistory} from './portal-payment-history';
import {BookedWeekCalendar} from './weekly-membership-calendar';
import {LearningOverview} from './learning-overview';
import {StudentDashboardOverview} from './student-dashboard-overview';
import {TraineePlan} from './trainee-plan';
import {JourneyNextStep} from './journey-next-step';
import {YttcCoursesPanel} from './yttc-courses-panel';
import {StudentEngagementPanel} from './student-engagement-panel';
import {profileChanged} from '../lib/student-profile';
import {PhoneShortcuts} from './phone-shortcuts';
import {useClassPlayer} from './class-player';
import { Loader,SharedConductorDisplay,LiveClassroom,StudentV2DashboardView,type StudentV2DashboardData,type StudentModuleBarId} from '@yogaos/ui';
import type {OnlineClassAccess,StudentPortalDashboard} from '@yogaos/contracts';
type Offer={id:string;course:{name:string;kind:string;hours:number;durationDays:number;syllabus:string;feeMinor:number;imageUrl?:string|null;rel_categoryId?:{name:string};rel_instructorId?:{displayName:string}|null};batch:{name:string;deliveryMode:string;startDate:string;branch:{name:string}};closesAt:string;seats:number};
type Catalog={name:string;slug:string;currency:string;courses:Offer[]};
type CourseApp={id:string;status:string;checkoutInvoice?:AdmissionInvoice|null;reviewNote?:string|null;feeMinor:number;offering:{id:string;course:{name:string;kind:string;hours:number};batch:{name:string};organization:{name:string;currency:string}}};
type Applications={courses:CourseApp[]};
const copy={student:{eyebrow:'STUDENT SPACE',title:'Your daily yoga practice',subtitle:'Book your classes, follow your schedule, track attendance and manage your learning.'},training:{eyebrow:'YOGA TEACHER TRAINING',title:'Your journey to becoming a yoga teacher',subtitle:'Explore published YTTC batches, track admission and access your training, assignments and certificates.'}};
const STUDENT_SECTIONS=[['Leaderboard','/leaderboard'],['My batches','#v2-batches'],['Classes & fees','#v2-classes'],['Calendar','#v2-calendar'],['Attendance','#v2-attendance'],['Practice','#v2-resources'],['Admissions','#v2-admissions']];
const money=(n:number,currency='INR')=>new Intl.NumberFormat('en-IN',{style:'currency',currency}).format(n/100);
const stateLabel=(s:string)=>s.toLowerCase().replaceAll('_',' ').replace(/^./,x=>x.toUpperCase());
function StudentDialog({children,onClose}:{children:React.ReactNode;onClose:()=>void}) {
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=ref.current; dialog?.showModal(); return ()=>dialog?.close();},[]);
 return createPortal(<dialog ref={ref} onCancel={e=>{e.preventDefault();onClose();}} className="fixed inset-0 m-auto max-h-[90vh] max-w-[95vw] overflow-auto rounded-2xl bg-white p-0 backdrop:bg-black/50 dark:bg-stone-900">{children}</dialog>,document.body);
}
export function JourneyDashboard({mode}:{mode:Exclude<Journey,'careers'>}){
 const router=useRouter();const {user,token,isLoading}=useAuth();const [catalog,setCatalog]=useState<Catalog[]>([]),[apps,setApps]=useState<Applications|null>(null),[student,setStudent]=useState<StudentPortalDashboard|null>(null),[studentToken,setStudentToken]=useState<string|null>(null),[catalogError,setCatalogError]=useState(''),[applicationError,setApplicationError]=useState(''),[studentError,setStudentError]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(''),[query,setQuery]=useState(''),[hours,setHours]=useState('all');
 const [studios,setStudios]=useState<{id:string;organization:{name:string}}[]|null>(null);
 const [v2Dashboard,setV2Dashboard]=useState<StudentV2DashboardData|null>(null),[v2Loading,setV2Loading]=useState(false),[v2Error,setV2Error]=useState<string|null>(null),[liveAccess,setLiveAccess]=useState<OnlineClassAccess|null>(null),[joiningSessionId,setJoiningSessionId]=useState<string|null>(null),[joinError,setJoinError]=useState<string|null>(null);
 const [joinedClassId,setJoinedClassId]=useState<string|null>(null);
 const [activeV2Tab,setActiveV2Tab]=useState<StudentModuleBarId>('v2-dashboard');
 const [admissionsLoaded,setAdmissionsLoaded]=useState(false);
 const seqRequest=useRef(0);
 const [seqModal,setSeqModal]=useState<{title:string;version:number;batchName:string;totalDurationMs:number;items:Array<{id:string;title:string;type:string;durationMs:number}>}|null>(null);
 const [seqLoading,setSeqLoading]=useState(false),[seqError,setSeqError]=useState<string|null>(null);
 const [livePresSessionId,setLivePresSessionId]=useState<string|null>(null);
 const openSequenceViewer=useCallback(async(sessionId:string)=>{if(!studentToken)return;const request=++seqRequest.current;setSeqLoading(true);setSeqError(null);setSeqModal(null);try{const data=await getApiClient().getStudentSessionSequence(sessionId,studentToken);if(request!==seqRequest.current)return;setSeqModal({title:data.sequenceTitle,version:data.versionNumber,batchName:data.batchName,totalDurationMs:data.totalDurationMs,items:data.items||[]});}catch(e:any){if(request===seqRequest.current)setSeqError(e?.message||'Unable to load sequence.');}finally{if(request===seqRequest.current)setSeqLoading(false);}},[studentToken]);
 const loadStudentDisplay=useCallback(async()=>{if(!livePresSessionId||!studentToken)throw new Error('Sign in to view presentation');const data=await getApiClient().getStudentLivePresentation(livePresSessionId,studentToken);if(!data.active||!data.display)throw new Error('Waiting for instructor presentation');return data.display;},[livePresSessionId,studentToken]);
 const loadV2Dashboard=useCallback(async(tok:string,quiet=false)=>{if(!quiet){setV2Loading(true);setV2Error(null);}try{const data=await getApiClient().getStudentV2Dashboard(tok);setV2Dashboard(data);}catch(e:any){if(!quiet)setV2Error(e?.message||'Unable to load your Batch V2 dashboard.');}finally{if(!quiet)setV2Loading(false);}},[]);
 const liveSession=v2Dashboard?.upcomingSessions.find(s=>s.id===joinedClassId);const classPlayer=useClassPlayer(liveAccess&&liveSession?.sequenceTitle&&liveSession.studentAccess.livePresentation?joinedClassId:null,studentToken);const liveTitle=liveSession?`${liveSession.batchName||liveSession.title} · ${liveSession.instructorName}`:'Online class';
 // The video server can take a moment to list someone who just connected, so the arrival is tried until it is saved: not saved means absent.
 async function recordJoin(){if(!joinedClassId||!studentToken)return;for(let attempt=1;;attempt++){try{await getApiClient().confirmStudentClassJoin(joinedClassId,studentToken);break;}catch(e){if(attempt===40)throw e;await new Promise(r=>setTimeout(r,attempt<4?attempt*800:15000));}}void loadV2Dashboard(studentToken,true);}
 async function handleJoinV2Class(sessionId:string){if(!studentToken||joiningSessionId)return;setJoiningSessionId(sessionId);setJoinError(null);try{const access=await getApiClient().getEnrolledStudentVideoAccess(sessionId,studentToken);setJoinedClassId(sessionId);setLiveAccess(access);}catch(e:any){setJoinError(e?.message||'Unable to join this live class right now.');}finally{setJoiningSessionId(null);}}
 const loadCatalog=useCallback(async()=>{setLoading(true);setCatalogError('');setCatalog([]);try{setCatalog(await instituteRequest<Catalog[]>(token?'/academy/admissions/discover':'/public/admissions/discover',token))}catch(e){setCatalogError(e instanceof Error?e.message:'Unable to load courses')}finally{setLoading(false)}},[token]);
 const requestId=useRef(0);
 const loadApplications=useCallback(async()=>{const id=++requestId.current;setApplicationError('');setApps(null);if(!token)return;try{const result=await instituteRequest<Applications>('/academy/admissions/mine',token);if(requestId.current===id)setApps(result)}catch(e){if(requestId.current===id)setApplicationError(e instanceof Error?e.message:'Unable to load applications')}},[token]);
 const hasV2StudentView = mode === 'student' && Boolean(studentToken);
 // Trainee signed in with a studio PIN: only their own studio's YTTC courses, not the public listing of every studio.
 const studioTrainee = mode === 'training' && Boolean(studentToken) && !user;
 useEffect(()=>{
  if(hasV2StudentView&&activeV2Tab!=='v2-admissions'&&!admissionsLoaded)return;
  if(!admissionsLoaded)setAdmissionsLoaded(true);
  void loadCatalog();
  const refresh=()=>void loadCatalog();
  window.addEventListener('focus',refresh);
  return()=>window.removeEventListener('focus',refresh);
 },[mode,loadCatalog,hasV2StudentView,activeV2Tab,admissionsLoaded]);
 useEffect(()=>{
  if(hasV2StudentView&&activeV2Tab!=='v2-admissions'&&!admissionsLoaded)return;
  void loadApplications();
  return()=>{requestId.current++};
 },[loadApplications,hasV2StudentView,activeV2Tab,admissionsLoaded]);
 useEffect(()=>{const sync=()=>setStudentToken(signInStorage.getItem('yogaos_student_token'));sync();window.addEventListener('yogaos-student-auth-changed',sync);return()=>window.removeEventListener('yogaos-student-auth-changed',sync)},[]);
 useEffect(()=>{if(mode!=='student'||!studentToken){setV2Dashboard(null);return;}void loadV2Dashboard(studentToken);
  // "Join class" appears by itself when the class starts.
  const refresh=()=>{if(document.visibilityState==='visible')void loadV2Dashboard(studentToken,true);};const timer=setInterval(refresh,30000);window.addEventListener('focus',refresh);return()=>{clearInterval(timer);window.removeEventListener('focus',refresh);};},[mode,studentToken,loadV2Dashboard]);
 useEffect(()=>{if(hasV2StudentView)return;let alive=true;setStudent(null);setStudentError('');const refresh=()=>{if(!studentToken)return;getApiClient().getStudentPortalDashboard(studentToken).then(d=>{if(!alive)return;if(d.academyJourney&&d.academyJourney!==mode){signInStorage.removeItem('yogaos_student_token');signInStorage.removeItem('yogaos_student_profile');window.dispatchEvent(new Event('yogaos-student-auth-changed'));setStudentError('Open a learning record for this account type.');return;}setStudent(d);setStudentError('')}).catch(e=>{if(!alive)return;setStudentError(e.message||'Student session unavailable.');if([401,403].includes(e.status)&&signInStorage.getItem('yogaos_student_token')===studentToken){signInStorage.removeItem('yogaos_student_token');signInStorage.removeItem('yogaos_student_profile');window.dispatchEvent(new Event('yogaos-student-auth-changed'))}})};refresh();window.addEventListener('focus',refresh);return()=>{alive=false;window.removeEventListener('focus',refresh)}},[studentToken,mode,hasV2StudentView]);
 async function openEnrollment(id:string,destination:string){setBusy(id);setApplicationError('');try{const res=await instituteRequest<{token:string}>(`/academy/admissions/course/${id}/portal`,token,null,'POST');const previous=signInStorage.getItem('yogaos_student_token');if(previous)await getApiClient().logoutStudentPortal(previous).catch(()=>{});signInStorage.setItem('yogaos_student_token',res.token);signInStorage.removeItem('yogaos_student_profile');window.dispatchEvent(new Event('yogaos-student-auth-changed'));router.push(destination)}catch(e){setApplicationError(e instanceof Error?e.message:'Unable to activate learning access')}finally{setBusy('')}}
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
   if(!path||signInStorage.getItem('yogaos_student_token'))return;
   const result=await instituteRequest<{token:string}>(`/academy/admissions${path}`,token,null,'POST');
   if(alive&&!signInStorage.getItem('yogaos_student_token')){
    signInStorage.setItem('yogaos_student_token',result.token);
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
   const previous=signInStorage.getItem('yogaos_student_token');
   if(previous)await getApiClient().logoutStudentPortal(previous).catch(()=>{});
   signInStorage.setItem('yogaos_student_token',result.token);
   window.dispatchEvent(new Event('yogaos-student-auth-changed'));
  }catch(e){setStudentError(e instanceof Error?e.message:'Could not switch studio')}finally{setBusy('')}
 }
 const offers=catalog.flatMap(org=>org.courses.map(o=>({org,o}))).filter(({org,o})=>(mode==='student'?o.course.kind==='GENERAL':o.course.kind==='YTTC')&&(hours==='all'||o.course.hours===Number(hours))&&`${org.name} ${o.course.name} ${o.batch.name} ${o.batch.branch.name}`.toLowerCase().includes(query.toLowerCase()));
 const who=user?.fullName||student?.student.fullName;
 const appliedOffers=new Set((apps?.courses||[]).map(a=>a.offering.id));
 const admissionsContent=(<>
  {mode==='student'&&user&&studios&&studios.length>1&&<section aria-label="Linked studios" className={cardStyle}>
   <h2 className="text-lg font-semibold">My studios</h2>
   <p className="mt-1 text-sm text-stone-500">Choose a studio to open its classes and attendance.</p>
   <div className="mt-3 flex flex-wrap gap-2">{studios.map(s=><button type="button" key={s.id} className={s.id===student?.student.id?buttonStyle:secondaryStyle} aria-pressed={s.id===student?.student.id} disabled={!!busy} onClick={()=>void switchStudio(s.id)}>{busy===s.id?'Opening…':s.organization.name}</button>)}</div>
  </section>}
  {user&&<section id="my-applications" className="space-y-4 scroll-mt-36"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-serif text-2xl">My admissions</h2><button className={secondaryStyle} onClick={()=>void loadApplications()}><RefreshCw size={14} className="mr-2"/>Refresh</button></div>{applicationError&&<p role="alert" className="text-sm text-red-600">{applicationError}</p>}{!apps?<p>{applicationError?'Application data unavailable. Refresh to retry.':'Loading applications…'}</p>:<><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{[['Applications',matchingApps.length],['Awaiting review',matchingApps.filter(a=>['SUBMITTED','UNDER_REVIEW','WAITLISTED'].includes(a.status)).length],['Approved / active',confirmed.length]].map(([label,v])=><div className={cardStyle} key={label}><p className="text-xs text-stone-500">{label}</p><p className="mt-2 text-2xl font-bold">{v}</p></div>)}</div>{matchingApps.map(a=><article className={cardStyle} key={a.id}><div className="flex flex-wrap justify-between gap-3"><div><h3 className="text-lg font-semibold">{a.offering.course.name}</h3><p className="mt-1 text-sm text-stone-500">{a.offering.organization.name} · {a.offering.batch.name}</p></div><span className="self-start rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-900">{stateLabel(a.status)}</span></div>{a.reviewNote&&<p className="mt-3 text-sm">{a.reviewNote}</p>}{a.status==='APPROVED'&&<CourseCheckout id={a.id} feeMinor={a.feeMinor} currency={a.offering.organization.currency} invoice={a.checkoutInvoice} token={token}/>}{a.status==='CONFIRMED'&&<div className="mt-4 flex flex-wrap gap-2"><button disabled={!!busy} className={buttonStyle} onClick={()=>void openEnrollment(a.id,`/${mode}#learning`)}>{busy===a.id?'Opening…':mode==='student'?'Open student dashboard':'Open training dashboard'}</button><button disabled={!!busy} className={secondaryStyle} onClick={()=>void openEnrollment(a.id,`/${mode}#booked-week`)}>My classes</button><button disabled={!!busy} className={secondaryStyle} onClick={()=>void openEnrollment(a.id,`/${mode}#payment-history`)}>Payments & receipts</button></div>}</article>)}{!matchingApps.length&&<p className="text-sm text-stone-500">No applications yet. Choose a published course below.</p>}</>}</section>}
  <section id="opportunities" className="space-y-5 scroll-mt-28"><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-widest text-emerald-600">Applications open</p><h2 className="mt-2 font-serif text-3xl">{mode==='training'?'Open YTTC programs':'Available yoga courses'}</h2></div><button className={secondaryStyle} onClick={()=>void loadCatalog()}><RefreshCw size={14} className="mr-2"/>Refresh</button></div><div className="flex flex-wrap gap-3"><label className="relative min-w-0 basis-full flex-1 sm:basis-auto"><Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-500"/><input aria-label="Search courses and institutes" className={`${inputStyle} pl-9`} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search courses, institutes or locations"/></label>{mode!=='student'&&<select aria-label="Filter YTTC hours" value={hours} onChange={e=>setHours(e.target.value)} className={`${inputStyle} sm:w-48`}><option value="all">All training hours</option>{[50,100,200,300,500].map(h=><option key={h} value={h}>{h} hours</option>)}</select>}</div>{catalogError&&<p role="alert" className="text-sm text-red-600">{catalogError}</p>}{loading?<Loader label="Loading published opportunities…" />:catalogError?<p className="text-sm text-stone-500">Listings unavailable. Refresh to retry.</p>:<><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{offers.map(({org,o})=><article className={`${cardStyle} flex flex-col gap-3`} key={o.id}>{o.course.imageUrl?<img className="h-36 w-full rounded-xl object-cover" src={o.course.imageUrl} alt={o.course.name}/>:<div className="flex h-24 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">{mode==='student'?<BookOpen size={36}/>:<GraduationCap size={36}/>}</div>}<p className="text-xs font-semibold uppercase tracking-wider text-emerald-600">{org.name} · {o.course.rel_categoryId?.name|| (mode==='training'?'Teacher training':'Yoga course')}</p><h3 className="font-serif text-xl">{o.course.name}</h3><p className="text-sm text-stone-500">{o.batch.name} · {o.batch.branch.name} · {o.batch.deliveryMode}</p><div className="grid grid-cols-2 gap-2 rounded-lg bg-stone-100 p-3 text-xs dark:bg-stone-800"><span><strong>{o.course.hours} hrs</strong><br/>Training hours</span><span><strong>{o.course.durationDays} days</strong><br/>Duration</span><span>{new Date(o.batch.startDate)>new Date()?`Starts ${new Date(o.batch.startDate).toLocaleDateString('en-IN')}`:'Admissions open'}</span><span>Apply by {new Date(o.closesAt).toLocaleDateString('en-IN')}</span></div>{o.course.rel_instructorId&&<p className="text-sm">Instructor: {o.course.rel_instructorId.displayName}</p>}<p className="line-clamp-3 whitespace-pre-line text-sm text-stone-600 dark:text-stone-300">{o.course.syllabus}</p><div className="mt-auto flex justify-between border-t pt-3 text-sm"><div><p className="text-xs text-stone-500">Course fee · before applicable tax</p><strong className="text-xl">{o.course.feeMinor===0?'Free':money(o.course.feeMinor,org.currency)}</strong></div><span>{o.seats} seats</span></div>{appliedOffers.has(o.id)?<Link className={secondaryStyle} href="/applications">View existing application</Link>:o.seats>0?<Link className={buttonStyle} href={`/site/${org.slug}/apply/course/${o.id}`}>View course & apply <ArrowRight size={15} className="ml-2"/></Link>:<span className="text-sm text-stone-500">Fully booked</span>}</article>)}</div>{!offers.length&&<div className={cardStyle}>No matching published courses. Check back when an institute opens admissions.</div>}</>}</section>
 </>);
 return <div className="w-full space-y-8 pb-12">
 {!hasV2StudentView && <section className={`relative overflow-hidden rounded-[2rem] bg-emerald-950 px-6 text-white sm:px-10 ${who?'py-6 sm:py-8':'py-9 sm:py-14'}`}><div className="absolute -right-16 -top-20 h-72 w-72 rounded-full border border-emerald-600/30"/><div className="relative"><p className="text-xs font-semibold tracking-[.25em] text-emerald-200">{copy[mode].eyebrow}</p><p className="mt-4 text-sm text-emerald-200">{who?`Welcome, ${who}`:'Explore your options'}</p><h1 className={`mt-2 max-w-3xl font-serif ${who?'text-3xl sm:text-4xl':'text-3xl sm:text-5xl'}`}>{who?(mode==='student'?'Student dashboard':'Training dashboard'):copy[mode].title}</h1><p className="mt-4 max-w-2xl text-sm leading-relaxed text-emerald-100 sm:text-base">{copy[mode].subtitle}</p><div className="mt-6 flex flex-wrap gap-3">{!isLoading&&!user&&!student?<><Link className="rounded-xl bg-white px-5 py-3 text-sm font-semibold text-emerald-950" href="/login">Sign in</Link><Link className="rounded-xl border border-emerald-400 px-5 py-3 text-sm" href="/#enquire">Send an enquiry</Link></>:null}{mode==='student'&&!student&&!user&&<Link href="/login" className="rounded-xl border border-emerald-400 px-5 py-3 text-sm">Existing studio student? Sign in</Link>}</div></div></section>}
 {!hasV2StudentView&&(user||studentToken)&&<PhoneShortcuts links={workspaceNavigation(mode,!!user,!!studentToken).map(([label,href])=>[label,href.replace(`/${mode}#`,'#')]).filter(([,href])=>![`/${mode}`,'/chats','/shop','#v2-shop','#payment-history'].includes(href))}/>}
 {!hasV2StudentView && !studioTrainee && <JourneyNextStep mode={mode} signedIn={!!user||!!student} hasLearning={!!student} applications={apps?.courses.filter(a=>mode==='student'?a.offering.course.kind==='GENERAL':a.offering.course.kind==='YTTC')??null} loading={!!user&&!apps&&!applicationError} busy={!!busy} onOpen={id=>void openEnrollment(id,`/${mode}`)}/>}
 {studioTrainee&&studentToken&&<TraineePlan key={`plan-${studentToken}`} token={studentToken}/>}
 {studioTrainee&&studentToken&&<YttcCoursesPanel token={studentToken} onEnrolled={()=>window.dispatchEvent(new Event('focus'))}/>}
 {!hasV2StudentView && mode==='student'&&(user||student)&&<StudentDashboardOverview dashboard={student} user={user} noStudio={studios?.length===0&&!!apps&&!confirmed.length&&!studentToken}/>}
 {hasV2StudentView&&studentToken&&<section aria-label="Batch V2 student dashboard" className="space-y-6 animate-fade-in">
  {liveAccess&&<LiveClassroom access={liveAccess} title={liveTitle} host={false} player={classPlayer} onConnected={recordJoin} onClosed={()=>setLiveAccess(null)} onError={setJoinError}/>}
  <StudentV2DashboardView
   mode="SELF"
   dashboard={v2Dashboard}
   loading={v2Loading}
   error={v2Error}
   onRetry={()=>void loadV2Dashboard(studentToken)}
   onRefresh={()=>void loadV2Dashboard(studentToken)}
   onJoinLiveClass={id=>void handleJoinV2Class(id)}
   joiningSessionId={joiningSessionId}
   joinError={joinError}
   onUpdateProfile={async(payload)=>{await getApiClient().updateStudentSelfProfile(payload,studentToken);profileChanged();await loadV2Dashboard(studentToken);}}
   onOpenSequence={id=>void openSequenceViewer(id)}
   onOpenLivePresentation={id=>{setLivePresSessionId(id);}}
   onTabChange={setActiveV2Tab}
   phoneMenuSlot={<PhoneShortcuts links={STUDENT_SECTIONS}/>}
   navEndSlot={<Link href="/leaderboard" className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-stone-600 hover:bg-stone-100 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-emerald-300"><Trophy size={14} aria-hidden="true"/>Leaderboard</Link>}
   practiceSlot={<StudentEngagementPanel studentToken={studentToken}/>}
   paymentsSlot={user&&token?<AcademyPaymentHistory key={`payments-${token}`} token={token}/>:<PortalPaymentHistory key={`payments-${studentToken}`} token={studentToken}/>}
   admissionsSlot={admissionsContent}
   classesSlot={<StudentClassesPanel studentToken={studentToken}/>}
   shopSlot={<ShopPanel token={studentToken}/>}
  />
  {(seqLoading||seqError||seqModal)&&<StudentDialog onClose={()=>{seqRequest.current++;setSeqModal(null);setSeqError(null);setSeqLoading(false);}}><div className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 shadow-2xl space-y-3 dark:border-stone-800 dark:bg-stone-900"><div className="flex items-start justify-between gap-2"><div><p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Practice Sequence · Read-Only</p><h3 className="text-lg font-semibold">{seqModal?`${seqModal.title} (v${seqModal.version})`:'Loading sequence…'}</h3>{seqModal&&<p className="text-xs text-stone-500">{seqModal.batchName} · {Math.max(1,Math.round(seqModal.totalDurationMs/60000))} min</p>}</div><button type="button" className={secondaryStyle} onClick={()=>{seqRequest.current++;setSeqModal(null);setSeqError(null);setSeqLoading(false);}}>Close</button></div>{seqLoading&&<Loader label="Loading steps…" />}{seqError&&<p role="alert" className="text-xs text-rose-600">{seqError}</p>}{seqModal&&(seqModal.items.length===0?<p className="py-6 text-center text-xs text-stone-500">This published sequence has no timeline items yet.</p>:<ol className="divide-y divide-stone-100 text-xs dark:divide-stone-800">{seqModal.items.map((item,i)=><li key={item.id} className="py-2.5 flex items-center justify-between gap-2"><span><strong>{i+1}.</strong> {item.title} <span className="text-stone-400">({item.type})</span></span><span className="font-mono text-stone-500">{Math.round(item.durationMs/1000)}s</span></li>)}</ol>)}</div></StudentDialog>}
  {livePresSessionId&&<StudentDialog onClose={()=>setLivePresSessionId(null)}><div className="w-[92vw] max-w-6xl bg-stone-950 p-2 sm:p-3"><div className="mb-2 flex justify-end"><button type="button" className={secondaryStyle} onClick={()=>setLivePresSessionId(null)}>Close</button></div><SharedConductorDisplay sessionId={livePresSessionId} participant failClosed pollMs={3000} load={loadStudentDisplay}/></div></StudentDialog>}
 </section>}
 {!hasV2StudentView&&!studioTrainee&&mode==='training'&&(user||student)&&<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[
  {label:'YTTC batches',value:loading||catalogError?'—':catalog.reduce((n,o)=>n+o.courses.filter(c=>c.course.kind==='YTTC'&&c.seats>0).length,0),Icon:GraduationCap},
  {label:'Confirmed admissions',value:user&&apps?confirmed.length:'—',Icon:CheckCircle2},
  {label:'Course applications',value:apps?matchingApps.length:'—',Icon:BookOpen},
  {label:'Upcoming booked classes',value:student?student.upcomingBookings.length:'—',Icon:CalendarDays}
 ].map(({label,value,Icon})=><article className={cardStyle} key={label}><Icon size={22} className="mb-3 text-emerald-600"/><p className="text-xs text-stone-500">{label}</p><p className="mt-2 text-3xl font-semibold">{value}</p></article>)}</div>}
 {!hasV2StudentView&&mode==='training'&&student&&studentToken&&<LearningOverview key={studentToken} mode={mode} student={student} token={studentToken} coursesHref={studioTrainee?'#yttc-courses':undefined}/>}
 {!hasV2StudentView&&student&&<BookedWeekCalendar dashboard={student} onOpen={()=>router.push(`/${mode}#learning`)}/>}
 {!hasV2StudentView&&user&&token&&<AcademyPaymentHistory key={`payments-${token}`} token={token}/>}
 {studioTrainee&&studentToken&&student&&<PortalPaymentHistory key={`payments-${studentToken}`} token={studentToken}/>}
 {!hasV2StudentView&&mode==='student'&&student&&studentToken&&<LearningOverview key={studentToken} mode={mode} student={student} token={studentToken}/>}
 {!hasV2StudentView&&studentToken&&!student&&!studentError&&<Loader label="Loading your learning workspace…" />}
 {!hasV2StudentView&&user&&!studentToken&&apps&&<div className={cardStyle}><h2 className="font-semibold">{confirmed.length?'Choose your enrolled course':'Start your learning journey'}</h2><p className="mt-2 text-sm text-stone-500">{confirmed.length?'Open a confirmed admission below to connect your studio and view classes, attendance and academic progress.':'Your personal learning analytics become available once your institute confirms your enrollment. Browse the published courses below.'}</p></div>}
 {studentError&&<p className="rounded-lg border border-amber-300 p-3 text-sm">{studentError} <Link href={`/login?mode=${mode}${user?'':'&method=mobile'}`} className="underline">Sign in again</Link></p>}
 {!hasV2StudentView&&!studioTrainee&&admissionsContent}
 </div>
}
