-- AlterTable: Add optional unique link from ConductorV2Session to ClassSessionInstance
ALTER TABLE "ConductorV2Session" ADD COLUMN "classSessionId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "ConductorV2Session_classSessionId_key" ON "ConductorV2Session"("classSessionId");

-- AddForeignKey
ALTER TABLE "ConductorV2Session" ADD CONSTRAINT "ConductorV2Session_classSessionId_fkey" FOREIGN KEY ("classSessionId") REFERENCES "ClassSessionInstance"("id") ON DELETE SET NULL ON UPDATE CASCADE;
