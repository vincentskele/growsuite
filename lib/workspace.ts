import { Prisma } from "@prisma/client";
import { db } from "./db";
import { seedDemo } from "./demo";
import { germinationReminderPlantId, germinationReminderPrefix, harvestWindow, parentStrainsForStrain, shiftDate, wateringReminderPlantId } from "./domain";

type Tx = Prisma.TransactionClient;
export const photoSelect = { id: true, date: true, caption: true, demoPath: true, strainId: true, plantId: true, batchId: true, journalId: true, projectId: true, demo: true } as const;

export async function initialize() {
  if (await db.workspace.findUnique({ where: { id: "local" } })) return;
  try {
    await db.$transaction(async tx => {
      await tx.workspace.create({ data: { id: "local" } });
      if (process.env.GROWSUITE_DEMO !== "false") await seedDemo(tx);
    }, { timeout: 20000 });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && await db.workspace.findUnique({ where: { id: "local" } }))) throw error;
  }
}

export async function loadWorkspace(readOnly = false) {
  if (!readOnly) await initialize();
  const [workspace, strains, plants, batches, spaces, assignments, journal, journalPlants, projects, projectLinks, projectNodes, milestones, nodes, ancestry, photos, transactions, reminders] = await db.$transaction([
    db.workspace.findUniqueOrThrow({ where: { id: "local" } }), db.strain.findMany({ orderBy: { name: "asc" } }),
    db.plant.findMany({ orderBy: [{ demo: "asc" }, { code: "asc" }] }), db.batch.findMany({ orderBy: { acquired: "desc" } }),
    db.space.findMany({ orderBy: { name: "asc" } }), db.assignment.findMany({ orderBy: { from: "desc" } }),
    db.journal.findMany({ orderBy: { date: "desc" } }), db.journalPlant.findMany(), db.project.findMany({ orderBy: { started: "desc" } }),
    db.projectLink.findMany(), db.projectNode.findMany(), db.milestone.findMany({ orderBy: { date: "asc" } }),
    db.geneticNode.findMany(), db.ancestry.findMany(), db.photo.findMany({ select: photoSelect, orderBy: { date: "desc" } }),
    db.inventory.findMany({ orderBy: { date: "desc" } }), db.reminder.findMany({ orderBy: { date: "asc" } }),
  ]);
  const lineage = { strains, nodes, ancestry };
  const expected = new Map(plants.filter(plant => plant.lifecycle === "Autoflower" && !plant.archived && !plant.harvested).flatMap(plant => {
    const strain = strains.find(row => row.id === plant.strainId);
    const from = harvestWindow(plant, strain, parentStrainsForStrain(lineage, plant.strainId)).from;
    return from ? [[plant.id, { title: `Start germinating a replacement for ${plant.name}`, date: shiftDate(from, -21), notes: germinationReminderPrefix + plant.id, demo: plant.demo }]] as const : [];
  }));
  const automatic = reminders.filter(row => germinationReminderPlantId(row.notes));
  const changes: Prisma.PrismaPromise<unknown>[] = [];
  for (const [plantId, desired] of expected) {
    const existing = automatic.find(row => germinationReminderPlantId(row.notes) === plantId);
    if (!existing) changes.push(db.reminder.upsert({ where: { id: `germination:${plantId}` }, create: { id: `germination:${plantId}`, ...desired }, update: {} }));
    else if (!existing.done && (existing.title !== desired.title || existing.date !== desired.date || existing.demo !== desired.demo)) changes.push(db.reminder.update({ where: { id: existing.id }, data: desired }));
  }
  for (const row of automatic) if (!row.done && !expected.has(germinationReminderPlantId(row.notes) || "")) changes.push(db.reminder.delete({ where: { id: row.id } }));
  if (!readOnly && changes.length) await db.$transaction(changes);
  const currentReminders = !readOnly && changes.length ? await db.reminder.findMany({ orderBy: { date: "asc" } }) : reminders;
  const repeatSettings = await db.$queryRaw<{ id: string; repeatDays: number; repeatCount: number }[]>`SELECT "id", "repeatDays", "repeatCount" FROM "Reminder"`;
  const repeatsById = new Map(repeatSettings.map(row => [row.id, row]));
  const [sortRows, positions] = await Promise.all([
    db.$queryRaw<{ plantSort: string }[]>`SELECT "plantSort" FROM "Workspace" WHERE "id" = 'local'`,
    db.$queryRaw<{ id: string; manualOrder: number | null }[]>`SELECT "id", "manualOrder" FROM "Plant"`,
  ]);
  const positionById = new Map(positions.map(row => [row.id, row.manualOrder]));
  return { workspace: { ...workspace, plantSort: sortRows[0]?.plantSort || "stage" }, strains, plants: plants.map(plant => ({ ...plant, manualOrder: positionById.get(plant.id) ?? null, createdAt: plant.createdAt.toISOString() })), batches, spaces, assignments, journal, journalPlants, projects, projectLinks, projectNodes, milestones, nodes, ancestry, photos, transactions, reminders: currentReminders.map(row => ({ ...row, repeatDays: repeatsById.get(row.id)?.repeatDays ?? 0, repeatCount: repeatsById.get(row.id)?.repeatCount ?? 0, notes: wateringReminderPlantId(row.notes) || germinationReminderPlantId(row.notes) ? "" : row.notes, kind: wateringReminderPlantId(row.notes) ? "Watering" : germinationReminderPlantId(row.notes) ? "Germination" : "General", plantId: wateringReminderPlantId(row.notes) || germinationReminderPlantId(row.notes) })) };
}

export type WorkspaceData = Awaited<ReturnType<typeof loadWorkspace>>;

const tables = ["workspace", "strain", "space", "project", "batch", "plant", "assignment", "journal", "journalPlant", "inventory", "geneticNode", "ancestry", "projectLink", "projectNode", "milestone", "photo", "reminder"] as const;
type Table = typeof tables[number];
type Row = Record<string, unknown>;
type Dump = Record<Table, Row[]>;

function table(tx: Tx, name: Table) {
  return tx[name] as unknown as {
    findMany: () => Promise<Row[]>;
    createMany: (options: { data: Row[] }) => Promise<unknown>;
    deleteMany: () => Promise<unknown>;
    updateMany: (options: { where: Row; data: Row }) => Promise<unknown>;
  };
}

async function snapshot(tx: Tx, includeImages: boolean) {
  return Object.fromEntries(await Promise.all(tables.map(async name => {
    let rows: Row[] = name === "photo" && !includeImages ? await tx.photo.findMany({ select: photoSelect }) : await table(tx, name).findMany();
    if (name === "workspace") {
      const sort = await tx.$queryRaw<{ plantSort: string }[]>`SELECT "plantSort" FROM "Workspace" WHERE "id" = 'local'`;
      rows = rows.map(row => ({ ...row, plantSort: sort[0]?.plantSort || "stage" }));
    }
    if (name === "plant") {
      const positions = await tx.$queryRaw<{ id: string; manualOrder: number | null }[]>`SELECT "id", "manualOrder" FROM "Plant"`;
      const byId = new Map(positions.map(row => [row.id, row.manualOrder]));
      rows = rows.map(row => ({ ...row, manualOrder: byId.get(String(row.id)) ?? null }));
    }
    if (name === "reminder") {
      const repeats = await tx.$queryRaw<{ id: string; repeatDays: number; repeatCount: number }[]>`SELECT "id", "repeatDays", "repeatCount" FROM "Reminder"`;
      const byId = new Map(repeats.map(row => [row.id, row]));
      rows = rows.map(row => ({ ...row, repeatDays: byId.get(String(row.id))?.repeatDays ?? 0, repeatCount: byId.get(String(row.id))?.repeatCount ?? 0 }));
    }
    return [name, rows.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [
      key, value instanceof Uint8Array ? Buffer.from(value).toString("base64") : value,
    ])))];
  }))) as Dump;
}

export async function exportWorkspace(includeImages: boolean, readOnly = false) {
  if (!readOnly) await initialize();
  return { format: includeImages ? "growsuite-backup" : "growsuite-export", version: 1, tables: await db.$transaction(tx => snapshot(tx, includeImages), { timeout: 30000 }) };
}

export function checkAcyclic(edges: { childId: string; parentId: string }[]) {
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) adjacency.set(edge.childId, [...(adjacency.get(edge.childId) || []), edge.parentId]);
  const active = new Set<string>();
  const visited = new Set<string>();
  function visit(id: string) {
    if (active.has(id)) throw new Error("This relationship would create circular ancestry.");
    if (visited.has(id)) return;
    active.add(id);
    for (const parent of adjacency.get(id) || []) visit(parent);
    active.delete(id);
    visited.add(id);
  }
  for (const id of adjacency.keys()) visit(id);
}

function validateDump(value: unknown): Dump {
  const backup = value as { format?: string; version?: number; tables?: Dump } | null;
  if (backup?.format !== "growsuite-backup" || backup.version !== 1 || !backup.tables) throw new Error("Select a GrowSuite backup file.");
  for (const name of tables) {
    if (!Array.isArray(backup.tables[name]) || backup.tables[name].some(row => !row || typeof row !== "object" || Array.isArray(row))) throw new Error("The backup is incomplete.");
  }
  if (backup.tables.workspace.length !== 1 || backup.tables.workspace[0].id !== "local") throw new Error("Invalid workspace in backup.");
  checkAcyclic(backup.tables.ancestry.map(row => ({ childId: String(row.childId), parentId: String(row.parentId) })));
  checkAcyclic(backup.tables.project.flatMap(row => [row.motherProjectId, row.fatherProjectId].filter((id): id is string => typeof id === "string" && !!id).map(parentId => ({ childId: String(row.id), parentId }))));
  return backup.tables;
}

async function replaceRows(tx: Tx, dump: Dump) {
  await tx.project.updateMany({ data: { motherId: null, fatherId: null, motherProjectId: null, fatherProjectId: null } });
  for (const name of [...tables].reverse()) await table(tx, name).deleteMany();
  for (const name of tables) {
    const rows = dump[name].map(row => {
      if (name === "project") return { ...row, motherId: null, fatherId: null, motherProjectId: null, fatherProjectId: null };
      if (name === "workspace") { const { plantSort, ...base } = row; return base; }
      if (name === "plant") { const { manualOrder, ...base } = row; return base; }
      if (name === "reminder") { const { repeatDays, repeatCount, ...base } = row; return base; }
      if (name !== "photo") return row;
      return {
        ...row,
        original: typeof row.original === "string" ? Buffer.from(row.original, "base64") : null,
        thumbnail: typeof row.thumbnail === "string" ? Buffer.from(row.thumbnail, "base64") : null,
      };
    });
    if (rows.length) await table(tx, name).createMany({ data: rows });
  }
  const plantSort = dump.workspace[0].plantSort;
  if (typeof plantSort === "string" && ["stage", "youngest", "oldest", "custom"].includes(plantSort)) await tx.$executeRaw`UPDATE "Workspace" SET "plantSort" = ${plantSort} WHERE "id" = 'local'`;
  for (const row of dump.plant) if (typeof row.manualOrder === "number" && Number.isSafeInteger(row.manualOrder)) await tx.$executeRaw`UPDATE "Plant" SET "manualOrder" = ${row.manualOrder} WHERE "id" = ${String(row.id)}`;
  for (const row of dump.reminder) {
    const days = typeof row.repeatDays === "number" && Number.isSafeInteger(row.repeatDays) && row.repeatDays > 0 ? row.repeatDays : 0;
    const count = typeof row.repeatCount === "number" && Number.isSafeInteger(row.repeatCount) && row.repeatCount > 0 ? row.repeatCount : 0;
    await tx.$executeRaw`UPDATE "Reminder" SET "repeatDays" = ${days}, "repeatCount" = ${count} WHERE "id" = ${String(row.id)}`;
  }
  for (const row of dump.project) {
    await tx.project.update({ where: { id: String(row.id) }, data: { motherId: row.motherId as string | null, fatherId: row.fatherId as string | null, motherProjectId: typeof row.motherProjectId === "string" ? row.motherProjectId : null, fatherProjectId: typeof row.fatherProjectId === "string" ? row.fatherProjectId : null } });
  }
  // Older backups have no project-to-strain link. Recover unambiguous name matches.
  for (const row of dump.project.filter(row => !Object.hasOwn(row, "strainId"))) {
    const name = String(row.name).trim().toLocaleLowerCase();
    const matches = dump.strain.filter(strain => String(strain.name).trim().toLocaleLowerCase() === name);
    if (matches.length === 1) await tx.project.update({ where: { id: String(row.id) }, data: { strainId: String(matches[0].id) } });
  }
}

export async function restoreWorkspace(value: unknown) {
  const data = validateDump(value);
  await db.$transaction(tx => replaceRows(tx, data), { timeout: 30000 });
}

export async function removeDemo() {
  await db.$transaction(async tx => {
    const dump = await snapshot(tx, true);
    const references: Partial<Record<Table, Record<string, Table>>> = {
      project: { strainId: "strain", motherId: "plant", fatherId: "plant", motherProjectId: "project", fatherProjectId: "project" }, batch: { strainId: "strain", projectId: "project" },
      plant: { strainId: "strain", batchId: "batch" }, assignment: { plantId: "plant", spaceId: "space" },
      journal: { spaceId: "space" }, journalPlant: { journalId: "journal", plantId: "plant" },
      inventory: { batchId: "batch", plantId: "plant" }, geneticNode: { strainId: "strain", plantId: "plant", batchId: "batch" },
      ancestry: { childId: "geneticNode", parentId: "geneticNode" }, projectLink: { fromId: "project", toId: "project" },
      projectNode: { projectId: "project", nodeId: "geneticNode" }, milestone: { projectId: "project" },
      photo: { strainId: "strain", plantId: "plant", batchId: "batch", journalId: "journal", projectId: "project" },
    };
    const retained = new Set<Row>();
    function keep(name: Table, row: Row) {
      if (retained.has(row)) return;
      retained.add(row);
      if (name === "reminder" && typeof row.notes === "string") {
        const plantId = wateringReminderPlantId(row.notes) || germinationReminderPlantId(row.notes);
        const plant = plantId && dump.plant.find(record => record.id === plantId);
        if (plant) keep("plant", plant);
      }
      for (const [field, target] of Object.entries(references[name] || {})) {
        const ref = row[field] ? dump[target].find(record => record.id === row[field]) : undefined;
        if (ref) keep(target, ref);
      }
    }
    const joins: Table[] = ["journalPlant", "projectLink", "projectNode"];
    for (const name of tables) {
      if (!joins.includes(name)) for (const row of dump[name]) if (!row.demo) keep(name, row);
    }
    // Preserve registry nodes and inventory ledgers for retained records.
    for (const row of dump.geneticNode) {
      if (["strain", "batch", "plant"].some(name => dump[name as Table].some(record => record.id === row[name + "Id"] && retained.has(record)))) keep("geneticNode", row);
    }
    for (const row of dump.inventory) if (dump.batch.some(batch => batch.id === row.batchId && retained.has(batch))) keep("inventory", row);
    // Preserve historical joins, lineage, and assignments of retained origins.
    for (const [name, field, target] of [
      ["assignment", "plantId", "plant"], ["journalPlant", "journalId", "journal"], ["projectLink", "fromId", "project"],
      ["projectNode", "projectId", "project"], ["ancestry", "childId", "geneticNode"],
    ] as const) {
      let size = -1;
      while (size !== retained.size) {
        size = retained.size;
        for (const row of dump[name]) if (dump[target].some(origin => origin.id === row[field] && retained.has(origin))) keep(name, row);
      }
    }
    for (const name of tables) dump[name] = dump[name].filter(row => retained.has(row)).map(row => "demo" in row ? { ...row, demo: false } : row);
    await replaceRows(tx, dump);
  }, { timeout: 30000 });
}

export function createCsv(dump: Dump, selected?: string | null) {
  const chosen = selected && tables.includes(selected as Table) ? [selected as Table] : tables;
  const rows = chosen.flatMap(name => dump[name].map(row => ({ table: name, ...row })));
  const keys = ["table", ...new Set(rows.flatMap(row => Object.keys(row)).filter(key => key !== "table"))];
  const cell = (value: unknown) => {
    let text = value == null ? "" : String(value);
    if (typeof value === "string" && /^[=+\-@\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return [keys.map(cell).join(","), ...rows.map(row => keys.map(key => cell((row as Row)[key])).join(","))].join("\r\n");
}
