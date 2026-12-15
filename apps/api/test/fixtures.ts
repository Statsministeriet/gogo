import { readFileSync } from "node:fs";
import type { Source } from "../src/import/config.js";

export function fixtures() {
  const config: Source = JSON.parse(readFileSync("examples/billetto-import.json", "utf8"));
  const page = JSON.parse(readFileSync("examples/billetto-eksempeldata.json", "utf8"));
  return { config, page, jazz: page.events[0], market: page.events[1] };
}
