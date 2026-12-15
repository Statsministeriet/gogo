import assert from "node:assert/strict";
import test from "node:test";
import { preview } from "../src/import/preview.js";
import { fixtures } from "./fixtures.js";

test("disabled example produces two events, three dates and two distinct places", () => {
  const { config, page } = fixtures();
  const result = preview(config, page);
  assert.equal(result.source.enabled, false);
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.events.map(event => [event.title, event.kind, event.mainCategory]), [
    ["Vinterjazz på Havnen", "DAY", "musik"], ["Julehygge på Højbro Plads", "DAY", "marked"],
  ]);
  assert.deepEqual(result.venues.map(v => v.name), ["Pakhuset", "Højbro Plads"]);
  assert.deepEqual(result.organizers.map(o => o.displayName), ["Havnens Koncerter", undefined]);
  assert.deepEqual(result.occurrences.map(d => [d.externalId, d.startsAt, d.ticketUrl, d.priceFromOre]), [
    ["d-101", "2027-02-05T19:00:00.000Z", "https://billetter.example.org/d-101", 19950],
    ["d-102", "2027-02-06T20:00:00.000Z", "https://billetter.example.org/d-102", 22500],
    ["d-103", "2027-12-11T13:00:00.000Z", undefined, 0],
  ]);
});

test("paths and lookups are configurable and preserve leading zeros", () => {
  const { config, page, jazz } = fixtures();
  config.input.itemsPath = "data.shows";
  config.mapping.event.title = "details.title";
  config.mapping.event.mainCategory = { from: "category", map: { music: "jazz" } };
  jazz.details = { title: "Jazztitel" };
  jazz.id = "001";
  const result = preview(config, { ...page, data: { shows: [jazz] } });
  assert.equal(result.events[0]?.title, "Jazztitel");
  assert.equal(result.events[0]?.mainCategory, "jazz");
  assert.equal(result.occurrences[0]?.eventExternalId, "001");
});

test("configuration rejects unknown keys, unsafe paths, unknown conversions and invalid schedules", () => {
  const { config, page } = fixtures();
  for (const invalid of [
    { ...config, sourceId: "_editorial" },
    { ...config, schemaVersion: 12 },
    { ...config, extra: true },
    { ...config, input: { ...config.input, path: "//other.example.org" } },
    { ...config, input: { ...config.input, itemsPath: "__proto__.events" } },
    { ...config, schedule: { ...config.schedule, cron: "62 * * * *" } },
    { ...config, schedule: { ...config.schedule, timezone: "Unknown" } },
    { ...config, mapping: { ...config.mapping, event: { ...config.mapping.event, kind: { from: "format", transform: "eval" } } } },
  ]) assert.throws(() => preview(invalid, page));
});

test("absent optional fields produce no phantom entities or free tickets", () => {
  const { config, page, market } = fixtures();
  delete market.dates[0].price_dkk;
  delete market.dates[0].location;
  delete market.promoter;
  const result = preview(config, page);
  assert.equal(result.venues.length, 1);
  assert.equal(result.organizers.length, 1);
  assert.equal(result.occurrences[2]?.priceFromOre, undefined);
  assert.equal(result.occurrences[2]?.venueExternalId, undefined);
  assert.equal(result.events[1]?.organizerExternalId, undefined);
});

test("price conversion validates currency, precision and integer bounds", () => {
  const { config, page, jazz } = fixtures();
  const date = jazz.dates[0];
  date.price_dkk = 1.15;
  assert.equal(preview(config, page).occurrences[0]?.priceFromOre, 115);
  for (const value of [-1, "1.999", "21474836.48", "NaN", ""]) {
    date.price_dkk = value;
    assert.equal(preview(config, page).problems[0]?.path, "events[0].dates[0].price_dkk");
  }
  date.price_dkk = 25;
  date.currency = "EUR";
  config.mapping.occurrences.fields.currency = "currency";
  assert.equal(preview(config, page).problems[0]?.status, "review");
});

test("missing required fields and unknown codes report the source path and isolate events", () => {
  const { config, page, jazz } = fixtures();
  jazz.category = "other";
  const result = preview(config, page);
  assert.equal(result.problems[0]?.status, "review");
  assert.equal(result.problems[0]?.path, "events[0].category");
  assert.deepEqual(result.events.map(e => e.externalId), ["e-43"]);
  jazz.category = "music";
  delete jazz.dates[1].id;
  assert.equal(preview(config, page).problems[0]?.path, "events[0].dates[1].id");
  delete jazz.id;
  assert.equal(preview(config, page).problems[0]?.path, "events[0].id");
});

test("identical rows collapse and conflicting venue data goes to review in either order", () => {
  const { config, page, jazz } = fixtures();
  page.events.push(structuredClone(jazz));
  assert.equal(preview(config, page).occurrences.length, 3);
  jazz.dates[0].location.city = "Odense";
  for (const events of [page.events, page.events.toReversed()]) {
    const result = preview(config, { ...page, events });
    assert.equal(result.problems.length, 2);
    assert.deepEqual(result.venues.map(v => v.externalId), ["v-10"]);
    assert.deepEqual(result.events.map(e => e.externalId), ["e-43"]);
  }
});

test("event timezone is separate from cron and rejects both DST gaps and overlaps", () => {
  const { config, page, market } = fixtures();
  const date = market.dates[0];
  date.start = "2027-06-30T12:00:00";
  delete date.end;
  assert.equal(preview(config, page).problems[0]?.status, "review");
  config.input.eventTimezone = "Europe/Copenhagen";
  assert.equal(preview(config, page).occurrences[2]?.startsAt, "2027-06-30T10:00:00.000Z");
  for (const start of ["2027-03-28T02:30:00", "2027-10-31T02:30:00"]) {
    date.start = start;
    assert.equal(preview(config, page).problems[0]?.status, "review");
  }
  date.start = "2027-10-31T02:30:00+02:00";
  assert.equal(preview(config, page).occurrences[2]?.startsAt, "2027-10-31T00:30:00.000Z");
});

test("periods require an end and invalid dates cannot affect other events", () => {
  const { config, page, market } = fixtures();
  const date = market.dates[0];
  for (const value of ["2027-02-29T11:00:00Z", "2027-12-11T16:00:00+99:00", "bad"]) {
    date.start = value;
    assert.equal(preview(config, page).problems[0]?.status, "rejected");
  }
  date.start = "2027-12-11T18:00:00+01:00";
  assert.equal(preview(config, page).problems[0]?.path, "events[1].dates[0].end");
  market.format = "period";
  delete date.end;
  assert.equal(preview(config, page).problems[0]?.status, "rejected");
  market.dates = [];
  assert.equal(preview(config, page).events.length, 2);
});
