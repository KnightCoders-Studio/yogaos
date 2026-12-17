import {SequenceV2Editor} from '../../../components/sequence-v2-editor';
export default async function NewSequenceV2({searchParams}:{searchParams:Promise<{folderId?:string}>}){
 const params=await searchParams;
 return <SequenceV2Editor id="new" initialFolderId={params.folderId}/>
}
