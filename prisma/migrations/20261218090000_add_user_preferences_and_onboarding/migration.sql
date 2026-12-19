-- CreateEnum
CREATE TYPE "DateFormat" AS ENUM ('DD_MM_YYYY', 'MM_DD_YYYY', 'YYYY_MM_DD');

-- AlterTable
ALTER TABLE "users"
    ADD COLUMN "currency" VARCHAR(3),
    ADD COLUMN "countryCode" VARCHAR(2),
    ADD COLUMN "dateFormat" "DateFormat" NOT NULL DEFAULT 'DD_MM_YYYY',
    ADD COLUMN "onboardingCompleted" BOOLEAN NOT NULL DEFAULT false;
