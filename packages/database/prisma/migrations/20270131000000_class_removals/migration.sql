-- A student the teacher took out of an online class cannot join it again until this is cleared.
ALTER TABLE "OnlinePresence" ADD COLUMN "removedAt" TIMESTAMP(3);
