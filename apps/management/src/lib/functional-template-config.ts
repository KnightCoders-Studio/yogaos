import {TimerElementConfigSchema,RepetitionLoopElementConfigSchema} from '@yogaos/timeline-engine';
/** Keep generated speech references when the template form rebuilds timing/display fields. */
export function functionalTemplateConfig(type:'TIMER'|'REPETITION_LOOP',fields:Record<string,unknown>,speech:Record<string,unknown>){
 return (type==='TIMER'?TimerElementConfigSchema:RepetitionLoopElementConfigSchema).parse({...speech,...fields});
}
