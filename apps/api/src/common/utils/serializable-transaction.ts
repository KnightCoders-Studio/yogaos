import { prisma, Prisma } from '@yogaos/database';

export async function serializableTransaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(operation, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (attempt >= 8 || !(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2034') {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 20 + Math.floor(Math.random() * 35)));
    }
  }
}
