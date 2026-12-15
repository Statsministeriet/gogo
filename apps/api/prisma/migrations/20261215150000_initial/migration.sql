-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "EventKind" AS ENUM ('DAY', 'LONG_RUNNING', 'FESTIVAL');

-- CreateEnum
CREATE TYPE "OrganizerKind" AS ENUM ('PERSON', 'ORGANIZATION');

-- CreateEnum
CREATE TYPE "PerformerKind" AS ENUM ('MUSIC_ACT', 'COMEDIAN', 'SPEAKER', 'STAGE_ACT', 'VISUAL_ARTIST', 'OTHER');

-- CreateEnum
CREATE TYPE "PerformanceRole" AS ENUM ('MAIN', 'SUPPORT', 'HOST', 'GUEST');

-- CreateEnum
CREATE TYPE "OccurrenceStatus" AS ENUM ('SCHEDULED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ImportTrigger" AS ENUM ('CRON', 'MANUAL');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "ImportEntity" AS ENUM ('EVENT', 'OCCURRENCE', 'VENUE', 'ORGANIZER', 'TOUR', 'PERFORMER', 'PERFORMANCE');

-- CreateEnum
CREATE TYPE "SourceRecordStatus" AS ENUM ('ACTIVE', 'REVIEW', 'MISSING', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "Organizer" (
    "id" SERIAL NOT NULL,
    "kind" "OrganizerKind" NOT NULL,
    "displayName" TEXT,
    "websiteUrl" TEXT,
    "imageUrl" TEXT,

    CONSTRAINT "Organizer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Performer" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "PerformerKind" NOT NULL,
    "description" TEXT,
    "imageUrl" TEXT,
    "websiteUrl" TEXT,

    CONSTRAINT "Performer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Performance" (
    "id" SERIAL NOT NULL,
    "performerId" INTEGER NOT NULL,
    "occurrenceId" INTEGER NOT NULL,
    "role" "PerformanceRole" NOT NULL DEFAULT 'MAIN',
    "startsAt" TIMESTAMPTZ(3),
    "endsAt" TIMESTAMPTZ(3),

    CONSTRAINT "Performance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tour" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "imageUrl" TEXT,

    CONSTRAINT "Tour_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Event" (
    "id" SERIAL NOT NULL,
    "kind" "EventKind" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "imageUrl" TEXT,
    "websiteUrl" TEXT,
    "mainCategory" TEXT NOT NULL,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "organizerId" INTEGER,
    "tourId" INTEGER,

    CONSTRAINT "Event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventOccurrence" (
    "status" "OccurrenceStatus" NOT NULL DEFAULT 'SCHEDULED',
    "id" SERIAL NOT NULL,
    "eventId" INTEGER NOT NULL,
    "venueId" INTEGER,
    "festivalId" INTEGER,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3),
    "allDay" BOOLEAN NOT NULL DEFAULT false,
    "priceFromOre" INTEGER,
    "ticketUrl" TEXT,

    CONSTRAINT "EventOccurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Venue" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "address" TEXT,
    "postalCode" TEXT,
    "city" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "websiteUrl" TEXT,
    "imageUrl" TEXT,
    "logoUrl" TEXT,
    "colorBg" TEXT,
    "colorText" TEXT,
    "categories" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "Venue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRun" (
    "id" SERIAL NOT NULL,
    "sourceId" TEXT NOT NULL,
    "configKey" TEXT NOT NULL,
    "configVersion" TEXT NOT NULL,
    "trigger" "ImportTrigger" NOT NULL,
    "status" "ImportStatus" NOT NULL,
    "scheduledFor" TIMESTAMPTZ(3),
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),
    "activeSource" TEXT,
    "leaseUntil" TIMESTAMPTZ(3),
    "scope" JSONB NOT NULL,
    "checkpointAfter" TEXT,
    "counts" JSONB NOT NULL,
    "errorSummary" JSONB,

    CONSTRAINT "ImportRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceRecord" (
    "sourceId" TEXT NOT NULL,
    "entityType" "ImportEntity" NOT NULL,
    "externalId" TEXT NOT NULL,
    "gogoId" INTEGER,
    "status" "SourceRecordStatus" NOT NULL,
    "mappedData" JSONB NOT NULL,
    "pendingData" JSONB,
    "lastSeenRunId" INTEGER,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SourceRecord_pkey" PRIMARY KEY ("sourceId","entityType","externalId")
);

-- CreateIndex
CREATE INDEX "Performer_kind_name_idx" ON "Performer"("kind", "name");

-- CreateIndex
CREATE INDEX "Performance_performerId_startsAt_idx" ON "Performance"("performerId", "startsAt");

-- CreateIndex
CREATE INDEX "Performance_occurrenceId_startsAt_idx" ON "Performance"("occurrenceId", "startsAt");

-- CreateIndex
CREATE INDEX "Event_organizerId_idx" ON "Event"("organizerId");

-- CreateIndex
CREATE INDEX "Event_tourId_idx" ON "Event"("tourId");

-- CreateIndex
CREATE INDEX "Event_kind_isPublished_idx" ON "Event"("kind", "isPublished");

-- CreateIndex
CREATE INDEX "EventOccurrence_startsAt_idx" ON "EventOccurrence"("startsAt");

-- CreateIndex
CREATE INDEX "EventOccurrence_endsAt_idx" ON "EventOccurrence"("endsAt");

-- CreateIndex
CREATE INDEX "EventOccurrence_eventId_startsAt_idx" ON "EventOccurrence"("eventId", "startsAt");

-- CreateIndex
CREATE INDEX "EventOccurrence_venueId_startsAt_idx" ON "EventOccurrence"("venueId", "startsAt");

-- CreateIndex
CREATE INDEX "EventOccurrence_festivalId_startsAt_idx" ON "EventOccurrence"("festivalId", "startsAt");

-- CreateIndex
CREATE INDEX "Venue_city_idx" ON "Venue"("city");

-- CreateIndex
CREATE UNIQUE INDEX "ImportRun_activeSource_key" ON "ImportRun"("activeSource");

-- CreateIndex
CREATE INDEX "ImportRun_sourceId_startedAt_idx" ON "ImportRun"("sourceId", "startedAt");

-- CreateIndex
CREATE INDEX "ImportRun_status_leaseUntil_idx" ON "ImportRun"("status", "leaseUntil");

-- CreateIndex
CREATE UNIQUE INDEX "ImportRun_sourceId_scheduledFor_key" ON "ImportRun"("sourceId", "scheduledFor");

-- CreateIndex
CREATE INDEX "SourceRecord_entityType_gogoId_idx" ON "SourceRecord"("entityType", "gogoId");

-- CreateIndex
CREATE INDEX "SourceRecord_lastSeenRunId_idx" ON "SourceRecord"("lastSeenRunId");

-- CreateIndex
CREATE INDEX "SourceRecord_sourceId_status_lastSeenRunId_idx" ON "SourceRecord"("sourceId", "status", "lastSeenRunId");

-- AddForeignKey
ALTER TABLE "Performance" ADD CONSTRAINT "Performance_performerId_fkey" FOREIGN KEY ("performerId") REFERENCES "Performer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Performance" ADD CONSTRAINT "Performance_occurrenceId_fkey" FOREIGN KEY ("occurrenceId") REFERENCES "EventOccurrence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "Organizer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_tourId_fkey" FOREIGN KEY ("tourId") REFERENCES "Tour"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventOccurrence" ADD CONSTRAINT "EventOccurrence_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventOccurrence" ADD CONSTRAINT "EventOccurrence_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventOccurrence" ADD CONSTRAINT "EventOccurrence_festivalId_fkey" FOREIGN KEY ("festivalId") REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceRecord" ADD CONSTRAINT "SourceRecord_lastSeenRunId_fkey" FOREIGN KEY ("lastSeenRunId") REFERENCES "ImportRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Constraints not expressible in Prisma 6.
ALTER TABLE "EventOccurrence"
    ADD CONSTRAINT "valid_event_interval" CHECK ("endsAt" >= "startsAt"),
    ADD CONSTRAINT "nonnegative_price" CHECK ("priceFromOre" >= 0),
    ADD CONSTRAINT "distinct_festival" CHECK ("festivalId" <> "eventId");

ALTER TABLE "Performance"
    ADD CONSTRAINT "valid_performance_interval" CHECK ("endsAt" >= "startsAt");

ALTER TABLE "ImportRun"
    ADD CONSTRAINT "schedule_matches_trigger" CHECK (("trigger" = 'CRON') = ("scheduledFor" IS NOT NULL)),
    ADD CONSTRAINT "reservation_matches_source" CHECK ("activeSource" = "sourceId");

ALTER TABLE "SourceRecord"
    ADD CONSTRAINT "linked_or_pending" CHECK ("gogoId" IS NOT NULL OR "status" = 'REVIEW');
