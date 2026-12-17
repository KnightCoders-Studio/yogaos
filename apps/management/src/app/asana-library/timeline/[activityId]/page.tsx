'use client';
import {useParams} from 'next/navigation';
import {PracticeActivityEditor} from '../../../../components/practice-activity-editor';
export default function AsanaTimelinePage(){
 const {activityId}=useParams<{activityId:string}>();
 return <PracticeActivityEditor id={activityId} studioAsana/>;
}
