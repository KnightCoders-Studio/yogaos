import { describe, it, expect } from 'vitest';
import { instituteResources } from '@yogaos/contracts';
import { validateInstituteInput } from '../src/modules/institute/institute.service.js';
const stock={productId:'p1',kind:'IN',quantity:3,reason:'Opening stock'};
const enrollment={courseId:'course1',studentId:'student1',batchId:null,invoiceId:null,trainingMinutes:0,attendancePercent:0,status:'ACTIVE'};
describe('Institute payload validation',()=>{
 it('accepts validated input',()=>expect(validateInstituteInput(instituteResources.stock!,stock)).toEqual(stock));
 it('rejects negative quantities and unexpected fields',()=>{expect(()=>validateInstituteInput(instituteResources.stock!,{...stock,quantity:-1})).toThrow();expect(()=>validateInstituteInput(instituteResources.stock!,{...stock,tenantId:'forged'})).toThrow();});
 it('rejects fractional values',()=>expect(()=>validateInstituteInput(instituteResources.stock!,{...stock,quantity:1.2})).toThrow());
 it('rejects mutable ownership of enrollment',()=>expect(()=>validateInstituteInput(instituteResources.enrollments!,{studentId:'student2'},enrollment)).toThrow());
 it('accepts a valid partial update',()=>expect(validateInstituteInput(instituteResources.enrollments!,{attendancePercent:90},enrollment).attendancePercent).toBe(90));
 it('rejects invalid URLs, dates and enum values',()=>{expect(()=>validateInstituteInput(instituteResources.assignments!,{courseId:'c',title:'Test',instructions:'Read',dueDate:'2026-02-30'})).toThrow();expect(()=>validateInstituteInput(instituteResources.pages!,{slug:'home',title:'Home',content:'Content',imageUrl:'javascript:alert(1)',status:'PUBLISHED'})).toThrow();expect(()=>validateInstituteInput(instituteResources.stock!,{...stock,kind:'UNKNOWN'})).toThrow();});
 it('accepts product details with an own SKU but no forged fields',()=>{
   const product={name:'Yoga mat',category:'MATS',priceMinor:120000,reorderLevel:2,status:'ACTIVE'};
   expect(validateInstituteInput(instituteResources.products!,product)).toMatchObject(product);
   expect(validateInstituteInput(instituteResources.products!,{...product,sku:'MANUAL-001'}).sku).toBe('MANUAL-001');
   expect(()=>validateInstituteInput(instituteResources.products!,{...product,tenantId:'forged'})).toThrow();
 });
});
