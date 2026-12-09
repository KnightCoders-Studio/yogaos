import { AsyncLocalStorage } from 'async_hooks';

export interface WorkerBranchScope {
  allBranches: boolean;
  allowedBranchIds: string[];
}

export interface WorkerExecutionContext {
  tenantId: string;
  branchId: string | null;
  branchScope: WorkerBranchScope;
  actorType: 'SYSTEM_WORKER';
}

const workerAls = new AsyncLocalStorage<WorkerExecutionContext>();

export function buildWorkerBranchContext(
  tenantId: string,
  branchId?: string | null
): WorkerExecutionContext {
  const normalizedBranchId = branchId ?? null;
  return {
    tenantId,
    branchId: normalizedBranchId,
    branchScope: normalizedBranchId
      ? { allBranches: false, allowedBranchIds: [normalizedBranchId] }
      : { allBranches: true, allowedBranchIds: [] },
    actorType: 'SYSTEM_WORKER',
  };
}

export const workerContext = {
  run<R>(context: WorkerExecutionContext, callback: () => R): R {
    return workerAls.run(context, callback);
  },
  get(): WorkerExecutionContext | undefined {
    return workerAls.getStore();
  },
};
