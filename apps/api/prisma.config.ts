import { config } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { defineConfig, env } from "prisma/config";

config({ path: "../../.env", quiet: true });

// The JS adapter splits scripts on every semicolon, including inside trigger
// functions. Send each migration as a single query for PostgreSQL to parse.
function withSqlScripts(adapter: Awaited<ReturnType<PrismaPg["connect"]>>) {
  adapter.executeScript = async sql => {
    await adapter.underlyingDriver().query(sql);
  };
  return adapter;
}

class MigrationAdapter extends PrismaPg {
  override async connect() {
    return withSqlScripts(await super.connect());
  }

  override async connectToShadowDb() {
    return withSqlScripts(await super.connectToShadowDb());
  }
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  experimental: { adapter: true },
  engine: "js",
  adapter: async () => new MigrationAdapter({ connectionString: env("DATABASE_URL") }),
});
