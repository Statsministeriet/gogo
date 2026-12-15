import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { preview, type Preview } from "./preview.js";

type Entity = "EVENT" | "OCCURRENCE" | "ORGANIZER" | "VENUE";
type Fields = Record<string, string | number | undefined>;
type Row = { id: number };

function linkedId(ids: Map<string, number>, key: string) {
  const id = ids.get(key);
  if (id === undefined) throw new Error("Mangler relation til " + key);
  return id;
}

// The local importer accepts one complete page. It never interprets omissions
// as deletions and never sets publication, cancellation or festival status.
export async function importSnapshot(db: PrismaClient, config: unknown, page: unknown, configKey: string) {
  const result = preview(config, page);
  const { source } = result;
  if (!source.enabled) throw new Error("Kilden er deaktiveret");
  if (source.input.mode !== "snapshot" || !result.complete || !result.events.length || result.problems.length) {
    throw new Error("Lokal import kræver én komplet, fejlfri side med events");
  }

  const run = await db.importRun.create({ data: {
    sourceId: source.sourceId, configKey,
    configVersion: createHash("sha256").update(JSON.stringify(source)).digest("hex"),
    trigger: "MANUAL", status: "RUNNING", scope: { mode: "snapshot", local: true },
    counts: { fetchedEvents: result.fetchedEvents },
  } });
  try {
    return await db.$transaction(async tx => {
      // The reservation lives inside this single transaction and is released
      // automatically on rollback. No long-running lease or network calls.
      await tx.importRun.update({ where: { id: run.id }, data: { activeSource: source.sourceId } });
      const counts = await storePage(tx, run.id, result);
      await tx.importRun.update({ where: { id: run.id }, data: {
        status: "SUCCEEDED", finishedAt: new Date(), activeSource: null, counts,
      } });
      return counts;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    await db.importRun.update({ where: { id: run.id }, data: {
      status: "FAILED", finishedAt: new Date(), errorSummary: { message: "Skrivning afbrudt" },
    } });
    throw error;
  }
}

async function storePage(tx: Prisma.TransactionClient, runId: number, page: Preview) {
  const sourceId = page.source.sourceId;
  const counts = { fetchedEvents: page.fetchedEvents, created: 0, updated: 0, unchanged: 0 };

  async function save<T extends Fields>(
    entityType: Entity, externalId: string, fields: T,
    create: () => Promise<Row>,
    find: (id: number) => Promise<Row>,
    update: (id: number, data: Partial<T>) => Promise<Row>,
  ) {
    const key = { sourceId, entityType, externalId };
    const where = { sourceId_entityType_externalId: key };
    const previous = await tx.sourceRecord.findUnique({ where });
    let id: number;
    if (!previous) {
      id = (await create()).id;
      counts.created++;
    } else {
      if (!previous.gogoId || previous.status !== "ACTIVE") throw new Error("Koblingen kræver gennemgang");
      id = previous.gogoId;
      const current = await find(id);
      const links = await tx.sourceRecord.findMany({ where: { entityType, gogoId: id } });
      const locked = new Set<string>();
      for (const link of links) {
        if (link.sourceId === "_editorial") {
          Object.keys(link.mappedData ?? {}).forEach(field => locked.add(field));
        } else if (link.sourceId !== sourceId || link.externalId !== externalId) {
          throw new Error("Flere kilder kræver en godkendt feltprioritet");
        }
      }
      const changes: Partial<T> = {};
      for (const field in fields) {
        const value = fields[field];
        if (value === undefined || locked.has(field)) continue;
        const before: unknown = Reflect.get(current, field);
        if ((before instanceof Date ? before.toISOString() : before) === value) continue;
        if (field === "eventId") throw new Error("Afholdelsen tilhører et andet event");
        changes[field] = value;
      }
      if (Object.keys(changes).length) {
        await update(id, changes);
        counts.updated++;
      } else {
        counts.unchanged++;
      }
    }

    const mappedData = { ...(previous?.mappedData as Prisma.JsonObject | undefined) };
    for (const [field, value] of Object.entries(fields)) {
      if (value !== undefined) mappedData[field] = value;
    }
    const observation = { mappedData, lastSeenRunId: runId, lastSeenAt: new Date() };
    if (previous) {
      await tx.sourceRecord.update({ where, data: observation });
    } else {
      await tx.sourceRecord.create({ data: { ...key, gogoId: id, status: "ACTIVE", ...observation } });
    }
    return id;
  }

  const organizers = new Map<string, number>();
  for (const { externalId, ...fields } of page.organizers) {
    organizers.set(externalId, await save("ORGANIZER", externalId, fields,
      () => tx.organizer.create({ data: fields }),
      id => tx.organizer.findUniqueOrThrow({ where: { id } }),
      (id, data) => tx.organizer.update({ where: { id }, data })));
  }

  const venues = new Map<string, number>();
  for (const { externalId, ...fields } of page.venues) {
    venues.set(externalId, await save("VENUE", externalId, fields,
      () => tx.venue.create({ data: fields }),
      id => tx.venue.findUniqueOrThrow({ where: { id } }),
      (id, data) => tx.venue.update({ where: { id }, data })));
  }

  const events = new Map<string, number>();
  for (const { externalId, organizerExternalId, ...event } of page.events) {
    const organizerId = organizerExternalId ? linkedId(organizers, organizerExternalId) : undefined;
    const fields = { ...event, organizerId };
    events.set(externalId, await save("EVENT", externalId, fields,
      () => tx.event.create({ data: fields }),
      id => tx.event.findUniqueOrThrow({ where: { id } }),
      (id, data) => tx.event.update({ where: { id }, data })));
  }

  for (const { externalId, eventExternalId, venueExternalId, ...date } of page.occurrences) {
    const venueId = venueExternalId ? linkedId(venues, venueExternalId) : undefined;
    const fields = { ...date, eventId: linkedId(events, eventExternalId), venueId };
    await save("OCCURRENCE", externalId, fields,
      () => tx.eventOccurrence.create({ data: fields }),
      id => tx.eventOccurrence.findUniqueOrThrow({ where: { id } }),
      (id, data) => tx.eventOccurrence.update({ where: { id }, data }));
  }
  return counts;
}
