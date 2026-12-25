-- Members a batch group gets by itself (students, teacher, owners) follow the batch. People added by hand stay.
ALTER TABLE "ChatParticipant" ADD COLUMN "auto" BOOLEAN NOT NULL DEFAULT false;

UPDATE "ChatParticipant" p SET "auto" = true
FROM "ChatRoom" r
WHERE r."id" = p."roomId" AND r."batchId" IS NOT NULL
  AND (p."actorType" = 'STUDENT' OR p."roleLabel" IN ('Owner', 'Teacher'));
