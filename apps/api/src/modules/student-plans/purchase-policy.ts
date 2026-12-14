import type { Prisma } from '@yogaos/database';
// A frozen pass is still owned. A future-dated pass is also reserved.
export function blocksRepeatPurchase(status:string, expiryDate:Date, now:Date):boolean {
 return status==='FROZEN'||(status==='ACTIVE'&&expiryDate>=now);
}
export function ownedPlanWhere(now:Date):Prisma.StudentMembershipWhereInput {
 return {deletedAt:null,OR:[{status:'FROZEN'},{status:'ACTIVE',expiryDate:{gte:now}}]};
}
export function unsettledPlanWhere():Prisma.TaxInvoiceWhereInput {
 return {OR:[{status:{in:['DRAFT','ISSUED','PARTIALLY_PAID']}},{status:'PAID',studentMembershipId:null}]};
}
