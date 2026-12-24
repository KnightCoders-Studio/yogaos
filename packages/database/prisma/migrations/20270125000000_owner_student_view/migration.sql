-- A studio owner opening a student's dashboard gets a read-only student session tied to their own login.
ALTER TABLE "StudentPortalSession" ADD COLUMN "viewerSessionId" TEXT;
CREATE INDEX "StudentPortalSession_viewerSessionId_idx" ON "StudentPortalSession"("viewerSessionId");
ALTER TABLE "StudentPortalSession" ADD CONSTRAINT "StudentPortalSession_viewerSessionId_fkey" FOREIGN KEY ("viewerSessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
