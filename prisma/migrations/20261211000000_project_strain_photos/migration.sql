ALTER TABLE "Project" ADD COLUMN "strainId" TEXT REFERENCES "Strain"("id") ON DELETE SET NULL ON UPDATE CASCADE;

UPDATE "Project" SET "strainId" = (
  SELECT "Strain"."id" FROM "Strain"
  WHERE lower(trim("Strain"."name")) = lower(trim("Project"."name"))
) WHERE (
  SELECT count(*) FROM "Strain"
  WHERE lower(trim("Strain"."name")) = lower(trim("Project"."name"))
) = 1;

CREATE INDEX "Project_strainId_idx" ON "Project"("strainId");
