const { PrismaClient } = require("@prisma/client");
const reference = require("../lib/breeder-reference.json");
const lineage = require("../lib/breeder-lineage.json");
const additionalLineage = require("../lib/additional-lineage.json");

const db = new PrismaClient();

function description(entry) {
  if (entry.breeder === "Sweet Funky Breeze Seeds") {
    return [
      "Mostly indica photoperiod. SeedFinder reports approximately 60 days of flowering, indoor/outdoor/greenhouse cultivation, and no feminized seed release.",
      `Lineage: ${entry.lineage}.`,
      `Listed descendant: ${entry.descendant}.`,
      "No user supplied aroma, taste, effects, or photos are listed on SeedFinder.",
      `Source: ${entry.source}`,
    ].join("\n");
  }
  return [
    "Autoflower.",
    entry.collection && `Collection: ${entry.collection}.`,
    entry.heritage && `Heritage: ${entry.heritage}.`,
    entry.indicaSativa && `Indica/sativa: ${entry.indicaSativa}.`,
    entry.size && `Size: ${entry.size}.`,
    entry.cycle && `Cycle time: ${entry.cycle}.`,
    entry.difficulty && `Grow difficulty: ${entry.difficulty}.`,
    entry.flavour && `Flavour: ${entry.flavour}.`,
    entry.growthOdour && `Growth odour: ${entry.growthOdour}.`,
    entry.archived && "Archived in the source catalog.",
    `Source: ${entry.source || reference.mephisto.source} (snapshot ${reference.snapshotDate}).`,
  ].filter(Boolean).join("\n");
}

async function main() {
  let created = 0;
  let skipped = 0;
  const strains = new Map((await db.strain.findMany({ include: { node: true } })).map(strain => [strain.name, strain]));
  async function ensureStrain(name, data) {
    let strain = strains.get(name);
    if (!strain) {
      strain = await db.strain.create({ data: { name, ...data, node: { create: {} } }, include: { node: true } });
      strains.set(name, strain);
      return strain;
    }
    if (!strain.node) {
      strain = await db.strain.update({ where: { id: strain.id }, data: { node: { create: {} } }, include: { node: true } });
      strains.set(name, strain);
    }
    return strain;
  }
  for (const entry of reference.entries) {
    const existing = strains.get(entry.name);
    if (existing) {
      skipped++;
      continue;
    }
    await ensureStrain(entry.name, { breeder: entry.breeder || reference.mephisto.breeder, description: description(entry) });
    created++;
  }

  const ancestry = await db.ancestry.findMany();
  const edges = new Map();
  const occupied = new Set();
  for (const edge of ancestry) {
    occupied.add(`${edge.childId}:${edge.role}`);
    edges.set(edge.childId, [...(edges.get(edge.childId) || []), edge.parentId]);
  }
  function createsCycle(childId, parentId) {
    const stack = [parentId];
    const seen = new Set();
    while (stack.length) {
      const id = stack.pop();
      if (id === childId) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      stack.push(...(edges.get(id) || []));
    }
    return false;
  }

  let parentsCreated = 0;
  let linksCreated = 0;
  let linksSkipped = 0;
  for (const entry of [...lineage.entries, ...additionalLineage.entries]) {
    const child = await ensureStrain(entry.name, {});
    if (entry.confidence && !child.description.includes(`Lineage note: ${entry.confidence}`)) {
      const description = [child.description, `Lineage note: ${entry.confidence}.`, `Lineage evidence: ${entry.source}`].filter(Boolean).join("\n");
      await db.strain.update({ where: { id: child.id }, data: { description } });
      child.description = description;
    }
    for (const [role, name] of [["Maternal", entry.maternal], ["Paternal", entry.paternal]]) {
      const key = `${child.node.id}:${role}`;
      if (occupied.has(key)) { linksSkipped++; continue; }
      if (!strains.has(name)) parentsCreated++;
      const parent = await ensureStrain(name, {
        description: `Referenced as a parent of ${entry.name}.\nSource: ${entry.source}`,
      });
      if (createsCycle(child.node.id, parent.node.id)) { linksSkipped++; continue; }
      await db.ancestry.create({ data: { childId: child.node.id, parentId: parent.node.id, role } });
      occupied.add(key);
      edges.set(child.node.id, [...(edges.get(child.node.id) || []), parent.node.id]);
      linksCreated++;
    }
  }
  console.log(`Breeder reference: created ${created} strains; skipped ${skipped} existing names; created ${parentsCreated} parent references and ${linksCreated} ancestry links; skipped ${linksSkipped} existing or circular links.`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
