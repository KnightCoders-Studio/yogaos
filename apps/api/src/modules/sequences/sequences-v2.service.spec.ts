import { beforeEach, describe, expect, it, vi } from 'vitest';
const { sequence, studioFolder } = vi.hoisted(() => ({
  sequence: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  studioFolder: { findFirst: vi.fn() },
}));
vi.mock('@yogaos/database', () => ({ prisma: { sequence, studioFolder, sequenceVersion: { create: vi.fn() } } }));
import { SequencesV2Service } from './sequences-v2.service.js';

const blank={schemaVersion:2,groups:[],items:[],totalDurationMs:0};
describe('SequencesV2Service folder persistence',()=>{
 const service=new SequencesV2Service();
 beforeEach(()=>vi.clearAllMocks());
 it('requires a sequence folder before creating a draft',async()=>{
  await expect(service.create('tenant','user',{title:'Morning',timeline:blank})).rejects.toThrow('A project folder is required');
  expect(sequence.create).not.toHaveBeenCalled();
 });
 it('validates and persists folder association on create and update',async()=>{
  studioFolder.findFirst.mockResolvedValue({id:'folder',kind:'SEQUENCE'});
  sequence.create.mockResolvedValue({id:'sequence',folderId:'folder'});
  await service.create('tenant','user',{title:'Morning',folderId:'folder',timeline:blank});
  expect(sequence.create.mock.calls[0][0].data.folderId).toBe('folder');
  sequence.findFirst.mockResolvedValue({id:'sequence',folderId:'folder'});
  sequence.update.mockResolvedValue({id:'sequence',folderId:'other'});
  studioFolder.findFirst.mockResolvedValue({id:'other',kind:'SEQUENCE'});
  await service.update('tenant','sequence',{title:'Morning',folderId:'other',timeline:blank});
  expect(sequence.update.mock.calls[0][0].data.folderId).toBe('other');
 });
 it('rejects folders owned by another tenant or for Asanas',async()=>{
  studioFolder.findFirst.mockResolvedValue(null);
  await expect(service.create('tenant','user',{title:'Morning',folderId:'foreign',timeline:blank})).rejects.toThrow('belongs to this studio');
  expect(studioFolder.findFirst).toHaveBeenCalledWith({where:{id:'foreign',tenantId:'tenant',kind:'SEQUENCE'}});
 });
});
