import { Temporal } from "@js-temporal/polyfill";
import { z } from "zod";

export class InputError extends Error {
  constructor(readonly path: string, message: string, readonly status: "rejected" | "review" = "rejected") {
    super(message);
  }
}

// Only traverse own properties of the JSON input, never evaluate expressions.
export function read(input: unknown, path: string): unknown {
  let value = input;
  for (const key of path.split(".")) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

type Lookup = string | { from: string; map: Record<string, string> };

export class Fields {
  constructor(private input: unknown, readonly prefix: string) {}

  error(path: string, message: string, status?: "review") {
    return new InputError(this.prefix + "." + path, message, status);
  }

  id(path: string) {
    const value = read(this.input, path);
    if (Number.isSafeInteger(value)) return String(value);
    return this.required(path);
  }

  text(path?: string) {
    if (!path) return undefined;
    const value = read(this.input, path);
    if (value == null) return undefined;
    if (typeof value !== "string") throw this.error(path, "Forventede tekst");
    return value.trim() || undefined;
  }

  required(path: string) {
    const value = this.text(path);
    if (!value) throw this.error(path, "Mangler værdi");
    return value;
  }

  lookup<T>(rule: Lookup, schema: z.ZodType<T>) {
    const path = typeof rule === "string" ? rule : rule.from;
    const key = this.required(path);
    const value = typeof rule === "string" ? key : Object.hasOwn(rule.map, key) ? rule.map[key] : undefined;
    const result = schema.safeParse(value);
    if (!result.success) throw this.error(path, "Ukendt værdi", "review");
    return result.data;
  }

  url(path?: string) {
    const value = this.text(path);
    if (!path || !value) return undefined;
    if (!z.httpUrl().safeParse(value).success) throw this.error(path, "Ugyldigt billetlink");
    return value;
  }

  price(rule?: { from: string }, currency?: string) {
    if (!rule) return undefined;
    const value = read(this.input, rule.from);
    if (value == null) return undefined;
    if (currency && this.text(currency) !== "DKK") {
      throw this.error(currency, "Prisen er ikke angivet i DKK", "review");
    }
    // Parse decimal digits directly so rounding never changes the amount.
    if ((typeof value === "number" || typeof value === "string") && /^\d+(\.\d{1,2})?$/.test(String(value))) {
      const [whole, fraction = ""] = String(value).split(".");
      const ore = Number(whole + fraction.padEnd(2, "0"));
      if (ore <= 2147483647) return ore;
    }
    throw this.error(rule.from, "Ugyldig pris i DKK");
  }

  instant(path: string, timezone?: string) {
    const value = this.required(path);
    if (z.iso.datetime({ offset: true }).safeParse(value).success) {
      return Temporal.Instant.from(value).toString({ smallestUnit: "millisecond" });
    }
    if (!z.iso.datetime({ local: true }).safeParse(value).success) {
      throw this.error(path, "Ugyldigt tidspunkt");
    }
    if (!timezone) throw this.error(path, "Mangler tidszone for eventet", "review");
    try {
      return Temporal.PlainDateTime.from(value)
        .toZonedDateTime(timezone, { disambiguation: "reject" })
        .toInstant().toString({ smallestUnit: "millisecond" });
    } catch {
      throw this.error(path, "Tvetydigt eller ikke-eksisterende lokalt tidspunkt", "review");
    }
  }

  // An absent relation is fine. A partly supplied one still needs a stable id.
  hasData(mapping: Record<string, Lookup>) {
    return Object.values(mapping).some(rule =>
      read(this.input, typeof rule === "string" ? rule : rule.from) != null
    );
  }
}
