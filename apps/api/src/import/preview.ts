import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { eventKind, organizerKind, sourceSchema, type Source } from "./config.js";
import { Fields, InputError, read } from "./fields.js";

function mapEvent({ mapping, input }: Source, item: unknown, path: string) {
  const fields = new Fields(item, path);
  const event = mapping.event;
  const externalId = fields.id(event.externalId);
  const kind = fields.lookup(event.kind, eventKind);

  const org = mapping.organizer;
  const organizer = org && fields.hasData(org) ? {
    externalId: fields.id(org.externalId),
    kind: fields.lookup(org.kind, organizerKind),
    displayName: fields.text(org.displayName),
  } : undefined;

  const { each, fields: date, venue: place } = mapping.occurrences;
  const dates = read(item, each) ?? [];
  if (!Array.isArray(dates)) throw fields.error(each, "Forventede en liste af datoer");
  const occurrences = dates.map((row, i) => {
    const f = new Fields(row, `${path}.${each}[${i}]`);
    const startsAt = f.instant(date.startsAt, input.eventTimezone);
    const endsAt = date.endsAt && f.text(date.endsAt) ? f.instant(date.endsAt, input.eventTimezone) : undefined;
    if (kind !== "DAY" && !endsAt) throw f.error(date.endsAt ?? "endsAt", "Perioden mangler en slutdato");
    if (endsAt && endsAt < startsAt) throw f.error(date.endsAt!, "Slut ligger før start");

    const venue = place && f.hasData(place) ? {
      externalId: f.id(place.externalId),
      name: f.required(place.name),
      city: f.required(place.city),
      address: f.text(place.address),
    } : undefined;

    return {
      venue,
      occurrence: {
        externalId: f.id(date.externalId),
        eventExternalId: externalId,
        venueExternalId: venue?.externalId,
        startsAt, endsAt,
        ticketUrl: f.url(date.ticketUrl),
        priceFromOre: f.price(date.priceFromOre, date.currency),
      },
    };
  });

  return {
    event: {
      externalId, kind,
      title: fields.required(event.title),
      description: fields.text(event.description),
      mainCategory: fields.lookup(event.mainCategory, z.string().min(1)),
      organizerExternalId: organizer?.externalId,
    },
    organizer,
    occurrences,
  };
}

type Group = ReturnType<typeof mapEvent>;
type Problem = {
  status: "review" | "rejected";
  externalId?: string;
  path: string;
  message: string;
};

function unique<T extends { externalId: string }>(items: (T | undefined)[]) {
  const result = new Map<string, T>();
  for (const item of items) if (item) result.set(item.externalId, item);
  return [...result.values()];
}

export function preview(config: unknown, page: unknown) {
  const source = sourceSchema.parse(config);
  const { itemsPath, pagination } = source.input;
  const items = read(page, itemsPath);
  if (!Array.isArray(items)) throw new InputError(itemsPath, "Forventede en liste af events");
  const problems: Problem[] = [];
  const groups: { data: Group; path: string }[] = [];
  items.forEach((item, index) => {
    const path = `${itemsPath}[${index}]`;
    try {
      groups.push({ data: mapEvent(source, item, path), path });
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      const id = read(item, source.mapping.event.externalId);
      problems.push({
        status: error.status, path: error.path, message: error.message,
        externalId: typeof id === "string" || Number.isSafeInteger(id) ? String(id) : undefined,
      });
    }
  });

  // Check all candidates before accepting any. A conflicting shared venue, for
  // example, holds back both events, regardless of which one came first.
  const seen = new Map<string, object>();
  const conflicts = new Set<string>();
  function track(type: string, value?: { externalId: string }) {
    if (!value) return;
    const key = type + ":" + value.externalId;
    if (seen.has(key) && !isDeepStrictEqual(seen.get(key), value)) conflicts.add(key);
    seen.set(key, value);
    return key;
  }

  const candidates = groups.map(({ data, path }) => ({
    data, path,
    keys: [
      track("Event", data.event), track("Organizer", data.organizer),
      ...data.occurrences.flatMap(d => [track("Venue", d.venue), track("Occurrence", d.occurrence)]),
    ],
  }));
  const accepted: Group[] = [];
  for (const { data, path, keys } of candidates) {
    const conflict = keys.find(key => key && conflicts.has(key));
    if (conflict) {
      problems.push({ status: "review", externalId: data.event.externalId, path, message: "Modstridende værdier for " + conflict });
    } else {
      accepted.push(data);
    }
  }

  const dates = accepted.flatMap(item => item.occurrences);
  return {
    source,
    fetchedEvents: items.length,
    complete: !pagination || read(page, pagination.nextPath) === null,
    problems,
    events: unique(accepted.map(item => item.event)),
    organizers: unique(accepted.map(item => item.organizer)),
    occurrences: unique(dates.map(item => item.occurrence)),
    venues: unique(dates.map(item => item.venue)),
  };
}

export type Preview = ReturnType<typeof preview>;
