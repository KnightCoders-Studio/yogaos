'use client';
import {useParams,useSearchParams} from 'next/navigation';
import {PracticeActivityEditor} from '../../../../components/practice-activity-editor';
export default function AsanaTimelinePage(){
 const {activityId}=useParams<{activityId:string}>();
 const searchParams=useSearchParams();
 return <PracticeActivityEditor id={activityId} studioAsana initialFolderId={searchParams.get('folderId')}/>;
}
