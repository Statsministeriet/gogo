Techstack
- Website/marketing: React, Vite
- Admin: Next.js 15, React.
- Mobilapp: Expo og React Native.
- Backend/API: NestJS med Prisma og PostgreSQL.
- Delt kode: En fælles shared-pakke; tRPC bruges til API-kald.
- Udvikling: npm workspaces og Turborepo; Docker Compose bruges blandt andet til lokal PostgreSQL.

## Datamodel og lokal import

Kør kommandoerne fra projektets rod med Node.js 24 og npm. Backendens model og importkode ligger i [apps/api](apps/api). Der er endnu ingen HTTP-server.

### Se eksempeldata uden database

```sh
npm ci
npm run preview
npm test
```

[Billetto-konfigurationen](apps/api/examples/billetto-import.json) er deaktiveret og bruger fiktive felter. Forhåndsvisningen læser kun lokale filer. Den viser to events, tre afholdelser, to steder og to arrangører. Den sammenligner ikke med gemt indhold.

Brug to filnavne for at afprøve en anden konfiguration og et andet JSON-svar. Relative stier regnes fra `apps/api`.

```sh
npm run preview -- examples/billetto-import.json examples/billetto-eksempeldata.json
```

- Angiv tidspunkter med UTC-offset eller Z. Hvis kilden leverer lokale klokkeslæt, skal `input.eventTimezone` angives særskilt fra cron-tidszonen. Uklare tidspunkter ved skift mellem sommer- og vintertid sendes til gennemgang.
- `dkkToOre` forventer danske kroner. Angiv en feltsti i `mapping.occurrences.fields.currency`, hvis valutaen fremgår af svaret. Nul er gratis, og en manglende pris er ukendt.
- Feltfejl vises med stien i svaret. Fejl og konflikter giver exitkode 1. Uafhængige events vises stadig.

### Start PostgreSQL og test lagring

Opret en lokal `.env` ud fra [.env.example](.env.example), hvis filen mangler. Erstat begge forekomster af `replace_me` med samme lokalt valgte adgangskode, fx en tilfældig hexstreng. Hold filen uden for Git.

```sh
docker compose up -d --wait postgres
npm run db:generate
npm run db:validate
npm run db:migrate
npm run typecheck
npm run test:db
```

PostgreSQL 17 lytter lokalt på port 5432. Testen opretter en midlertidig database på samme lokale server, kører alle migrationer og fjerner testdatabasen igen. Det kræver rettigheden `CREATEDB`. Stop serveren med `docker compose down`. Data ligger i en navngivet volume.

[Prisma-skemaet](apps/api/prisma/schema.prisma) bruger Prisma 6.19.3. [Prisma-konfigurationen](apps/api/prisma.config.ts) bruger JavaScript-motoren og PostgreSQL-adapter 7.10.1, der kan læse typen `name` i PostgreSQLs katalog. Prisma kan advare om, at adapteren overtager URL'en fra skemaet. Begge bruger `DATABASE_URL`. Brug migrationer til at installere databasekontrol af bl.a. tidsintervaller og festivalrelationer.

### Hvad kan importen gemme?

[importSnapshot](apps/api/src/import/store.ts) er en backendfunktion til én lille, komplet og fejlfri side fra en aktiveret kilde. [Databasetesten](apps/api/test/database.test.ts) viser et kald med en aktiveret kopi af eksemplet. Hele siden gemmes i én transaktion. Nye events starter som kladder. Hver kørsel får en historikpost med konfigurationens filnavn og hash.

`SourceRecord` identificerer en post ved kilde, type og eksternt id. Afholdelsens id skal være stabilt og unikt i hele kilden. En flyttet dato beholder sit Gogo-id. En udeladt værdi bevarer den eksisterende værdi. Feltnavne på en intern `_editorial`-post låser de tilsvarende felter. Importen ændrer hverken publicering eller aflysninger.

S3, planlagte kørsler, leverandørkald, flere sider, deltaimport og automatisk match på tværs af kilder er endnu ikke implementeret. Flere eksterne koblinger til samme Gogo-post stopper skrivningen, indtil der er aftalt regler for feltprioritet.
