# GrowSuite

GrowSuite is a self-hosted cultivation notebook for plant records, seed batches, genetic lineages, breeding projects, journal entries, growing spaces and photographs. It opens in a dark theme. Set `GROWSUITE_DEMO=true` before first launch if you want sample records that you can remove in Settings.

## Run with Docker Compose

```sh
docker compose up --build -d
```

Open http://localhost:3000. Compose applies the database migrations at startup and stores SQLite data and photographs in the `growsuite-data` volume.

For phone access on a trusted local network, set `GROWSUITE_BIND` to the host's LAN IP and open that IP on your phone. GrowSuite uses a single workspace. Put it behind an authenticated proxy or private VPN if you need remote access.

## Share a view only login

When password authentication is enabled, set `GROWSUITE_VIEWER_PASSWORD_SALT` to a fresh random hex string and `GROWSUITE_VIEWER_PASSWORD_HASH` to the hex output of `scryptSync(viewerPassword, viewerSalt, 32)`. Keep the viewer password separate from the owner password. For example, generate the values with Node.js:

```sh
node -e 'const {randomBytes,scryptSync}=require("node:crypto"); const password=randomBytes(24).toString("base64url"); const salt=randomBytes(16).toString("hex"); console.log("Viewer password:",password,"\nGROWSUITE_VIEWER_PASSWORD_SALT="+salt,"\nGROWSUITE_VIEWER_PASSWORD_HASH="+scryptSync(password,salt,32).toString("hex"))'
```

Add the two variables to the live instance's private environment, then restart it. Share the usual HTTPS URL and the generated viewer password. The login page accepts both passwords. Viewer sessions can read the workspace but all write requests are rejected by the server. Removing or changing the viewer hash also revokes existing viewer sessions.

## Run from source

Use Node.js 22.12 or newer.

```sh
cp .env.example .env
npm ci
npm run db:setup
npm run dev
```

The default database is `data/growsuite.sqlite`. Set `GROWSUITE_DEMO=false` before the first launch to start with an empty workspace. For a production build, run `npm run build` followed by `npm start`.

## Records and backups

- Harvesting archives the plant record and closes its current location assignment. Journal entries, photographs and genealogy stay linked to the permanent plant ID.
- Use **Mark watered** from a plant page, the overview, or the journal to record watering without naming an entry. Select the plants, choose a next watering interval from 0.5 to 7 days in half-day steps, and optionally add volume or notes. GrowSuite creates a timed check-in for each selected plant; the next watering closes its earlier check-in and asks for another interval.
- Open the bell to see due and overdue reminders, manage reminders, or enable browser notifications. A watering check-in asks whether the plant was watered or should be checked again later. System notifications require browser permission and a secure context, such as localhost or HTTPS; they are sent while the app is open.
- General reminders can repeat after a chosen number of days for a chosen number of additional occurrences. Completing one schedules the next; the final occurrence stays completed. Open a reminder to change its repeat settings or delete it.
- Each active autoflower with an estimated harvest start gets a reminder 21 days earlier to germinate its replacement. The reminder follows changes to the plant or strain estimate. Pending reminders disappear if the plant is harvested or archived; completed reminders stay in the calendar.
- Create a plant from the Seed Vault to optionally deduct a seed. The new plant and the inventory transaction are saved together. Use **Add activity** to record later changes to stock.
- Edit a seed batch and turn off **Include this batch in seed count** to keep bred or other batches in the vault without adding them to the overview and Seed Vault totals. Inventory and lineage remain available.
- Use **Genetics** to view ancestry and descendants, edit parent links and export the visible tree as a PNG.
- Plant galleries include photos from linked journal entries. Uploads retain the original and a generated thumbnail in SQLite. JPEG, PNG, WebP, GIF and AVIF are supported. HEIC support depends on the installed image decoder.
- Open a strain in Genetics and use **Upload photo** in Strain details to add your own reference pictures. The newest strain photo appears before breeder imagery on plant and seed batch cards when those records have no direct photo. Strain photos are included in workspace backups.
- Link a strain in a breeding project's **Associated strain** field. Its photos and photos on resulting seed batches appear in the project gallery alongside direct project uploads. Existing projects with a unique matching strain name are linked during migration; photos remain stored once and stay in backups.
- Use **Settings** to export JSON or CSV records, or to download a complete workspace backup with original photographs. Restoring a backup replaces the current workspace in one database transaction. The CSV export includes a `table` column that identifies the source table for each row.

Run `npm run typecheck` to check the TypeScript project.

## Breeder reference

Starting the app loads the dated breeder reference into the Strains list. You can also run `npm run catalog:import` after database setup. The import is repeatable: it adds missing strain names and parent links without replacing existing ancestry. It creates reference-only parent strains when a published parent is outside the catalog, but creates no seed inventory or plant records.

[`lib/breeder-lineage.json`](lib/breeder-lineage.json) records the direct parents of the 250 Mephisto listings with a breeder source for each cross, plus the SeedFinder parent record for Sunset Surfin'. [`lib/additional-lineage.json`](lib/additional-lineage.json) adds source-backed ancestry for reference parents, promotional freebies and the named crosses in the live collection. Parent roles follow the order shown in the published cross. The Ice³ and Mango Macaw product pages require their explanatory text to resolve the parents. Existing ancestry links take priority over the reference. Evil Breath II is marked as an inference from breeder tester prose; From Bucks Till Dawn remains unlinked because its direct parents were not found in the cited release.

The reference file is [`lib/breeder-reference.json`](lib/breeder-reference.json). Its December 8, 2026 snapshot contains 250 Mephisto Genetics autoflower listings, including archived lines, from the [official seed collection](https://ca.mephistogenetics.com/collections/seeds). The source reports 347 listings; the retrieved public page exposed only the first 250. Six additional freebie crosses are sourced from Mephisto's [Rainbow Sundae 11](https://mephistogenetics.com/blogs/news/rainbow-sundae-11-a-brand-new-artisanal-drop), [Mephmosa](https://uk.mephistogenetics.com/blogs/news/mephmosa-a-brand-new-signature-series-strain), and [Root Beer](https://mephistogenetics.com/blogs/news/root-beer-a-brand-new-signature-series-strain) release posts. Detailed collection, indica/sativa ratio, size, cycle, difficulty, flavour and odour fields are included where the source card supplied them. The single Sweet Funky Breeze Seeds entry is [Sunset Surfin'](https://seedfinder.eu/en/strain-info/sunset-surfin-nr039/sweet-funky-breeze-seeds), with its direct parents and published flowering and seed type information. These are reference records, not a claim that any seeds are owned.

Selected Mephisto strains have locally stored photos featured on the breeder's site in `public/breeder`: Grape Walker, Texas Ranger; The Bear Witch Project; MephistO'z; The Naked Gum; Evil Breath II; Rainbow Sundae 11; Starsky & Hooch; and Confetti Sundae. They appear on strain records and as labeled fallbacks on plant cards, plant details and seed batches without a user photo. Each record links to the breeder's product page or release post and credits the grower where named. Copies added to seed batch photo galleries are included in workspace backups, with source and grower credit in their captions. RS11 is a separate photoperiod parent reference and does not use the Rainbow Sundae 11 photo.

When selecting a strain for a new seed batch or plant, the form fills the breeder and known flowering type. Sunset Surfin' also fills regular seed type and its direct cross. Future self-bred strains can be added normally with your own breeder name.

Use **Add seed batch** in the Seed Vault to record a freebie pack. Select its strain or add the name printed on the pack if it is not in the reference. Enter the quantity you actually received; the reference import does not add seeds to inventory.
