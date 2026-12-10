/** Pure rules shared by admissions service and verification tests. */
export function remainingSeats(courseCapacity:number,courseCount:number,batchCapacity:number,batchCount:number){return Math.max(0,Math.min(courseCapacity-courseCount,batchCapacity-batchCount));}
export function courseTransitionAllowed(current:string,action:string){
 const transitions:Record<string,string[]>={SUBMITTED:['REVIEW','APPROVE','REJECT','WAITLIST'],UNDER_REVIEW:['REVIEW','APPROVE','REJECT','WAITLIST'],WAITLISTED:['REVIEW','APPROVE','REJECT','WAITLIST'],APPROVED:['CONFIRM','REJECT'],CONFIRMED:[],REJECTED:[]};
 return transitions[current]?.includes(action)??false;
}
export function invoiceCoversFee(invoice:{status:string;amountPaid:unknown;balanceDue:unknown}|null,feeMinor:number){return !!invoice&&invoice.status==='PAID'&&Number.isFinite(Number(invoice.amountPaid))&&Math.round(Number(invoice.amountPaid)*100)>=feeMinor&&Number(invoice.balanceDue)===0;}
