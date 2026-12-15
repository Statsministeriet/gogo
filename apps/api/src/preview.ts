import { readFile } from "node:fs/promises";
import { z } from "zod";
import { preview } from "./import/preview.js";
import { InputError } from "./import/fields.js";

const danishTime = new Intl.DateTimeFormat("da-DK", {
  timeZone: "Europe/Copenhagen", dateStyle: "long", timeStyle: "short",
});
const currency = new Intl.NumberFormat("da-DK", { style: "currency", currency: "DKK" });

async function json(path: string): Promise<unknown> {
  const text = await readFile(path, "utf8");
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Ugyldig JSON i " + path);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 0 && args.length !== 2) throw new Error("Angiv både konfiguration og eksempeldata");
  const [config, page] = args.length ? args : ["examples/billetto-import.json", "examples/billetto-eksempeldata.json"];
  const result = preview(await json(config!), await json(page!));
  const { source, events, occurrences, venues, organizers, problems } = result;

  console.log(`Forhåndsvisning · ${source.sourceId} · ${source.enabled ? "aktiv" : "på pause"}`);
  console.log(`${events.length} events, ${occurrences.length} afholdelser, ${venues.length} steder, ${organizers.length} arrangører`);
  for (const event of events) {
    const organizer = organizers.find(o => o.externalId === event.organizerExternalId);
    console.log(`\n${event.title} · ${event.kind} · ${event.mainCategory}`);
    if (organizer) console.log(organizer.displayName ?? (organizer.kind === "PERSON" ? "Privat arrangør" : "Ukendt arrangør"));
    const dates = occurrences.filter(d => d.eventExternalId === event.externalId);
    if (!dates.length) console.log("Kladde uden dato");
    for (const date of dates) {
      const venue = venues.find(v => v.externalId === date.venueExternalId);
      const price = date.priceFromOre;
      console.log([
        date.externalId, danishTime.format(new Date(date.startsAt)),
        venue && venue.name + ", " + venue.city,
        price == null ? "Ukendt pris" : price === 0 ? "Gratis" : currency.format(price / 100),
        date.ticketUrl,
      ].filter(Boolean).join(" · "));
    }
  }
  if (!result.complete) console.log("Kun en del af kilden er vist.");
  for (const problem of problems) {
    console.error(problem.status, problem.externalId ?? "?", problem.path, problem.message);
  }
  if (problems.length) process.exitCode = 1;
}

main().catch(error => {
  if (error instanceof z.ZodError) {
    for (const issue of error.issues) console.error(issue.path.join("."), issue.message);
  } else {
    console.error(error instanceof InputError ? error.path : "", error.message);
  }
  process.exitCode = 1;
});
