import { isValidCron } from "cron-validator";
import { z } from "zod";

const name = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/);
const path = z.string().refine(value => value.split(".").every(key =>
  /^[\w-]+$/.test(key) && !["__proto__", "constructor", "prototype"].includes(key)
), "Ugyldig feltsti");
const timezone = z.string().refine(value => {
  try {
    new Intl.DateTimeFormat("da-DK", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, "Ukendt tidszone");

const lookup = (target: z.ZodType<string>) => z.union([
  path,
  z.strictObject({ from: path, map: z.record(z.string(), target) }),
]);

export const eventKind = z.enum(["DAY", "LONG_RUNNING", "FESTIVAL"]);
export const organizerKind = z.enum(["PERSON", "ORGANIZATION"]);

export const sourceSchema = z.strictObject({
  schemaVersion: z.literal(1),
  sourceId: name,
  enabled: z.boolean(),
  schedule: z.strictObject({
    cron: z.string().refine(value => isValidCron(value), "Ugyldigt cron-udtryk"),
    timezone,
  }),
  input: z.strictObject({
    connector: z.literal("http-json"),
    connectionRef: name,
    path: z.string().regex(/^\/[\w-]+(?:\/[\w-]+)*\/?$/),
    itemsPath: path,
    eventTimezone: timezone.optional(),
    pagination: z.strictObject({
      type: z.literal("cursor"),
      parameter: name,
      nextPath: path,
    }).optional(),
    mode: z.enum(["snapshot", "delta"]),
  }),
  mapping: z.strictObject({
    event: z.strictObject({
      externalId: path,
      title: path,
      description: path.optional(),
      kind: lookup(eventKind),
      mainCategory: lookup(z.string().trim().min(1)),
    }),
    organizer: z.strictObject({
      externalId: path,
      displayName: path.optional(),
      kind: lookup(organizerKind),
    }).optional(),
    occurrences: z.strictObject({
      each: path,
      fields: z.strictObject({
        externalId: path,
        startsAt: path,
        endsAt: path.optional(),
        ticketUrl: path.optional(),
        priceFromOre: z.strictObject({ from: path, transform: z.literal("dkkToOre") }).optional(),
        currency: path.optional(),
      }),
      venue: z.strictObject({
        externalId: path,
        name: path,
        city: path,
        address: path.optional(),
      }).optional(),
    }),
  }),
});

export type Source = z.infer<typeof sourceSchema>;
