import { prisma, Prisma } from '@yogaos/database';

const MAX_ATTEMPTS = 6;

/** True for Postgres serialization failures / deadlocks that are safe to retry from scratch. */
export function isRetryableTransactionError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';
}

/**
 * Runs `operation` in a SERIALIZABLE transaction and retries it when Postgres aborts it
 * because another request touched the same rows at the same time. Only use for operations
 * whose side effects all happen inside `tx` (they are rolled back before each retry).
 */
export async function serializableTransaction<T>(
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
  options: { timeout?: number; maxWait?: number } = {}
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(operation, { isolationLevel: 'Serializable', ...options });
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS || !isRetryableTransactionError(error)) {
        throw error;
      }
      // Small jittered backoff so colliding requests don't collide again.
      await new Promise((resolve) => setTimeout(resolve, 40 * attempt + Math.random() * 80));
    }
  }
}
