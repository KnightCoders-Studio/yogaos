import {describe,it,expect} from 'vitest';
import {remainingSeats,courseTransitionAllowed,invoiceCoversFee} from '../src/modules/institute/admission-policy.js';
describe('Academy admission policy',()=>{
 it('respects the tighter course and batch capacity',()=>{expect(remainingSeats(30,20,12,10)).toBe(2);expect(remainingSeats(30,30,20,0)).toBe(0);expect(remainingSeats(30,40,20,0)).toBe(0)});
 it('requires approval before enrollment and prevents duplicate confirmation',()=>{expect(courseTransitionAllowed('SUBMITTED','CONFIRM')).toBe(false);expect(courseTransitionAllowed('UNDER_REVIEW','APPROVE')).toBe(true);expect(courseTransitionAllowed('APPROVED','CONFIRM')).toBe(true);expect(courseTransitionAllowed('CONFIRMED','CONFIRM')).toBe(false);expect(courseTransitionAllowed('REJECTED','APPROVE')).toBe(false)});
 it('requires a fully paid invoice covering the actual quote',()=>{expect(invoiceCoversFee({status:'PAID',amountPaid:'35000.00',balanceDue:'0.00'},3500000)).toBe(true);expect(invoiceCoversFee({status:'PARTIALLY_PAID',amountPaid:10000,balanceDue:25000},3500000)).toBe(false);expect(invoiceCoversFee({status:'PAID',amountPaid:20000,balanceDue:0},3500000)).toBe(false);expect(invoiceCoversFee({status:'PAID',amountPaid:35000,balanceDue:1},3500000)).toBe(false);expect(invoiceCoversFee(null,3500000)).toBe(false)});
});
