import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { config } from "dotenv";
import { importSnapshot } from "../src/import/store.js";
import { fixtures } from "./fixtures.js";

config({ path: "../../.env", quiet: true });

function client(url: URL) {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href }) });
}

test("PostgreSQL", async t => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname), "Brug en lokal testserver");
  const admin = client(url);
  const name = "gogo_test_" + randomUUID().replaceAll("-", "");
  await admin.$executeRawUnsafe('CREATE DATABASE ' + name);
  url.pathname = "/" + name;
  const db = client(url);
  t.after(async () => {
    await db.$disconnect();
    await admin.$executeRawUnsafe('DROP DATABASE ' + name);
    await admin.$disconnect();
  });
  execFileSync("prisma", ["migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: url.href }, stdio: "inherit",
  });

  const { config, page, jazz, market } = fixtures();
  const apply = () => importSnapshot(db, config, page, "test-import.json");
  const dates = () => db.eventOccurrence.findMany({ orderBy: { startsAt: "asc" } });

  await t.test("disabled or incomplete source cannot write", async () => {
    await assert.rejects(apply, /deaktiveret/);
    config.enabled = true;
    page.next_cursor = "another-page";
    await assert.rejects(apply, /komplet/);
    page.next_cursor = null;
    assert.equal(await db.importRun.count(), 0);
    assert.equal(await db.event.count(), 0);
  });

  await t.test("imports nine drafts and references, then changes only one date", async () => {
    assert.deepEqual(await apply(), { fetchedEvents: 2, created: 9, updated: 0, unchanged: 0 });
    assert.equal(await db.event.count({ where: { isPublished: false } }), 2);
    assert.equal(await db.organizer.count(), 2);
    assert.equal(await db.venue.count(), 2);
    assert.equal(await db.sourceRecord.count(), 9);
    const before = await dates();
    assert.deepEqual(before.map(d => d.priceFromOre), [19950, 22500, 0]);
    assert.equal(before[0]!.venueId, before[1]!.venueId);
    assert.deepEqual(await apply(), { fetchedEvents: 2, created: 0, updated: 0, unchanged: 9 });
    jazz.dates[0].start = "2027-02-05T20:30:00+01:00";
    assert.deepEqual(await apply(), { fetchedEvents: 2, created: 0, updated: 1, unchanged: 8 });
    before[0]!.startsAt = new Date(jazz.dates[0].start);
    assert.deepEqual(await dates(), before);
    assert.equal(await db.importRun.count({ where: { status: "SUCCEEDED", activeSource: null } }), 3);
    assert.equal(await db.sourceRecord.count(), 9);
  });

  await t.test("a failed reassignment rolls back all earlier writes", async () => {
    const original = jazz.dates;
    const before = await dates();
    jazz.dates = [original[1]];
    market.dates.push(original[0]);
    jazz.name = "Skal rulles tilbage";
    await assert.rejects(apply, /andet event/);
    assert.deepEqual(await dates(), before);
    assert.equal(await db.event.count({ where: { title: jazz.name } }), 0);
    assert.equal(await db.importRun.count({ where: { status: "FAILED" } }), 1);
    jazz.dates = original;
    market.dates.pop();
  });

  await t.test("locks protect individual fields and omitted fields retain known values", async () => {
    const eventId = (await dates())[0]!.eventId;
    await db.event.update({ where: { id: eventId }, data: { title: "Låst", isPublished: true } });
    await db.sourceRecord.create({ data: {
      sourceId: "_editorial", externalId: String(eventId), entityType: "EVENT", gogoId: eventId,
      mappedData: { title: "Låst" }, status: "ACTIVE", lastSeenAt: new Date(),
    } });
    jazz.name = "Ny titel";
    jazz.dates[0].start = "2027-02-05T20:45:00+01:00";
    delete jazz.dates[0].price_dkk;
    assert.equal((await apply()).updated, 1);
    const event = await db.event.findUniqueOrThrow({ where: { id: eventId } });
    assert.equal(event.title, "Låst");
    assert.equal(event.isPublished, true);
    assert.equal((await dates())[0]!.priceFromOre, 19950);
    assert.equal((await dates())[0]!.startsAt.toISOString(), "2027-02-05T19:45:00.000Z");
  });

  await t.test("a festival, performances and cancellation belong to one tour stop", async () => {
    const [first, second] = await dates();
    const festival = await db.event.create({ data: { kind: "FESTIVAL", title: "Jazz", mainCategory: "musik" } });
    await db.event.update({ where: { id: first!.eventId }, data: { tour: { create: { title: "Danmark" } } } });
    const performer = await db.performer.create({ data: { name: "Anna", kind: "MUSIC_ACT" } });
    await db.eventOccurrence.update({ where: { id: first!.id }, data: {
      festivalId: festival.id, status: "CANCELLED",
      performances: { create: [{ performerId: performer.id, role: "HOST" }, { performerId: performer.id, role: "MAIN" }] },
    } });
    assert.equal(await db.performance.count({ where: { occurrenceId: first!.id } }), 2);
    assert.deepEqual((await dates())[1], second);
    assert.equal(await db.eventOccurrence.count({ where: { festivalId: festival.id } }), 1);
    await assert.rejects(db.eventOccurrence.update({ where: { id: second!.id }, data: { priceFromOre: -1 } }), /nonnegative_price/);
    await assert.rejects(db.eventOccurrence.create({
      data: { eventId: festival.id, startsAt: first!.startsAt },
    }), /period requires an end/);
    await assert.rejects(db.eventOccurrence.update({
      where: { id: second!.id }, data: { festivalId: (await dates())[2]!.eventId },
    }), /Invalid festival program/);
    await assert.rejects(db.event.update({
      where: { id: festival.id }, data: { kind: "DAY" },
    }), /kind conflicts/);
  });

  await t.test("one reservation per source and one registration per scheduled instant", async () => {
    const data = {
      trigger: "CRON", status: "RUNNING", scheduledFor: new Date("2027-01-01T10:00:00Z"),
      configKey: "test-import.json", configVersion: "1", scope: {}, counts: {},
      sourceId: "test", activeSource: "test",
    } as const;
    const run = await db.importRun.create({ data });
    await assert.rejects(db.importRun.create({
      data: { ...data, trigger: "MANUAL", scheduledFor: null },
    }), { code: "P2002" });
    await db.importRun.update({
      where: { id: run.id }, data: { activeSource: null, status: "SUCCEEDED", finishedAt: new Date() },
    });
    await assert.rejects(db.importRun.create({ data }), { code: "P2002" });
  });

  await t.test("identical external ids from a different source are independent", async () => {
    config.sourceId = "venue";
    assert.equal((await apply()).created, 9);
    const records = await db.sourceRecord.findMany({ where: { entityType: "EVENT", externalId: "e-42" } });
    assert.equal(records.length, 2);
    assert.notEqual(records[0]!.gogoId, records[1]!.gogoId);
  });
});
