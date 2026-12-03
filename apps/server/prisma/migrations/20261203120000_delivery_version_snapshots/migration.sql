ALTER TABLE "Project"
ADD COLUMN "deliveryRevisionCounter" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "DeliveryShare"
ADD COLUMN "revisionNo" INTEGER,
ADD COLUMN "snapshotJson" JSONB;

CREATE UNIQUE INDEX "DeliveryShare_projectId_revisionNo_key"
ON "DeliveryShare"("projectId", "revisionNo");
