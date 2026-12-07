-- CreateTable
CREATE TABLE "FleetTyre" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "pos" TEXT,
    "position" TEXT,
    "brand" TEXT,
    "size" TEXT,
    "installDate" TIMESTAMP(3) NOT NULL,
    "installOdometer" DECIMAL(14,1),
    "cost" DECIMAL(16,2),
    "supplierId" TEXT,
    "treadInitial" DECIMAL(6,2),
    "lifeKm" DECIMAL(14,1),
    "treadCurrent" DECIMAL(6,2),
    "measureDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'Montado',
    "removalDate" TIMESTAMP(3),
    "removalOdometer" DECIMAL(14,1),
    "mountReason" TEXT,
    "removalReason" TEXT,
    "replacedBy" TEXT,
    "notes" TEXT,
    "history" JSONB NOT NULL DEFAULT '[]',
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FleetTyre_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FleetTyre_code_key" ON "FleetTyre"("code");

-- CreateIndex
CREATE INDEX "FleetTyre_vehicleId_status_idx" ON "FleetTyre"("vehicleId", "status");

-- AddForeignKey
ALTER TABLE "FleetTyre" ADD CONSTRAINT "FleetTyre_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "FleetVehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

