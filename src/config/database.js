import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.ts';

export function createDatabase(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error('Укажи DATABASE_URL в .env.');
  }

  return new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });
}
