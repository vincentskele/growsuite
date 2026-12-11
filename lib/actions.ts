import type { Prisma } from "@prisma/client";
import sharp from "sharp";
import { db } from "./db";
import { categories, dateKey, germinationReminderPlantId, harvestWindow, knownStrainParents, plantStage, shiftDate, shiftWateringTime, stages, transactionTypes, wateringReminderPlantId, wateringReminderPrefix } from "./domain";
import { nextPlantCode, nextPlantName } from "./plant-naming";
import { checkAcyclic, initialize, removeDemo, restoreWorkspace } from "./workspace";

type Tx = Prisma.TransactionClient;
type Input = Record<string, unknown>;
const absent = (value: string) => value || null;

function fields(input: Input) {
  const string = (key: string) => typeof input[key] === "string" ? (input[key] as string).trim() : "";
  const required = (key: string, label = key) => {
    const value = string(key);
    if (!value) throw new Error(`Enter ${label}.`);
    return value;
  };
  const number = (key: string, integer = false) => {
    const raw = input[key];
    if (raw === "" || raw == null) return null;
    const value = Number(raw);
    if (!Number.isFinite(value) || (integer && (!Number.isSafeInteger(value) || value < 0))) throw new Error(`Enter a valid value for ${key}.`);
    return value;
  };
  const date = (key: string) => {
    const value = string(key);
    if (value && (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value.slice(0, 10) + "T12:00Z").toISOString().slice(0, 10) !== value.slice(0, 10))) throw new Error(`Enter a valid date for ${key}.`);
    return value;
  };
  const list = (key: string) => [...new Set(Array.isArray(input[key]) ? (input[key] as unknown[]).filter((id): id is string => typeof id === "string" && !!id) : [])];
  return { string, required, number, date, list };
}

async function updateAncestry(tx: Tx, childId: string, parents: { role: string; parentId: string | null }[]) {
  const roles = parents.map(parent => parent.role);
  const current = await tx.ancestry.findMany();
  const additions = parents.flatMap(parent => parent.parentId ? [{ childId, role: parent.role, parentId: parent.parentId, demo: false }] : []);
  checkAcyclic([...current.filter(edge => edge.childId !== childId || !roles.includes(edge.role)), ...additions]);
  await tx.ancestry.deleteMany({ where: { childId, role: { in: roles } } });
  if (additions.length) await tx.ancestry.createMany({ data: additions });
}

async function setBatchParents(tx: Tx, batchId: string, project: { motherId: string | null; fatherId: string | null }) {
  const node = await tx.geneticNode.findUniqueOrThrow({ where: { batchId } });
  const mother = project.motherId ? await tx.geneticNode.findUniqueOrThrow({ where: { plantId: project.motherId } }) : null;
  const father = project.fatherId ? await tx.geneticNode.findUniqueOrThrow({ where: { plantId: project.fatherId } }) : null;
  await updateAncestry(tx, node.id, [{ role: "Maternal", parentId: mother?.id ?? null }, { role: "Paternal", parentId: father?.id ?? null }]);
}

async function validateProjectLineage(tx: Tx) {
  const projects = await tx.project.findMany({ select: { id: true, motherProjectId: true, fatherProjectId: true } });
  checkAcyclic(projects.flatMap(project => [project.motherProjectId, project.fatherProjectId].filter((parentId): parentId is string => !!parentId).map(parentId => ({ childId: project.id, parentId }))));
}

async function resolveNamedProject(tx: Tx, name: string, childId: string) {
  if (!name) return null;
  const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
  const matches = (await tx.project.findMany({ select: { id: true, name: true } })).filter(project => normalize(project.name) === normalize(name));
  return matches.length === 1 && matches[0].id !== childId ? matches[0].id : null;
}

function inventoryDelta(type: string, amount: number) {
  if (!transactionTypes.includes(type) || amount <= 0) throw new Error("Choose an inventory activity and a positive quantity.");
  return ["Acquired", "Produced"].includes(type) ? amount : -amount;
}

async function addInventory(tx: Tx, batchId: string, type: string, amount: number, date: string, notes: string, plantId?: string) {
  const delta = inventoryDelta(type, amount);
  const updated = await tx.batch.updateMany({
    where: { id: batchId, quantity: { gte: Math.max(0, -delta) } },
    data: { quantity: { increment: delta } },
  });
  if (!updated.count) throw new Error("The seed batch does not have enough seeds.");
  await tx.inventory.create({ data: { batchId, plantId, type, date, delta, notes } });
}

export async function preparePhotos(form: FormData) {
  const fileList = form.getAll("files").filter((entry): entry is File => typeof entry !== "string" && entry.size > 0);
  if (!fileList.length) throw new Error("Choose at least one photograph.");
  if (fileList.length > 12 || fileList.some(file => file.size > 20 * 1024 * 1024)) throw new Error("Upload up to 12 photos at a time, with a 20 MB limit for each photo.");
  return Promise.all(fileList.map(async file => {
    const original = Buffer.from(await file.arrayBuffer());
    const image = sharp(original, { limitInputPixels: 64_000_000 });
    const meta = await image.metadata();
    if (!meta.format || !["jpeg", "png", "webp", "gif", "avif", "heif", "tiff"].includes(meta.format)) throw new Error("Choose a supported photograph format.");
    const mime = meta.format === "heif" ? (meta.compression === "av1" ? "image/avif" : "image/heic") : "image/" + meta.format;
    const thumbnail = await image.rotate().resize(760, 540, { fit: "inside", withoutEnlargement: true }).webp({ quality: 83 }).toBuffer();
    return { original, thumbnail, mime, caption: String(form.get("caption") || ""), date: fields({ date: form.get("date") }).date("date") || dateKey() };
  }));
}

export async function uploadPhotos(form: FormData) {
  const owner = String(form.get("target") || "");
  const id = String(form.get("id") || "");
  if (!id || !["strain", "plant", "batch", "journal", "project"].includes(owner)) throw new Error("Choose a record for the photographs.");
  const photos = await preparePhotos(form);
  await db.photo.createMany({ data: photos.map(photo => ({ ...photo, [owner + "Id"]: id })) });
}

export async function mutate(action: string, input: Input, photos: Prisma.PhotoCreateWithoutJournalInput[] = []) {
  await initialize();
  if (action === "restore") return restoreWorkspace(input.backup);
  if (action === "clearDemo") return removeDemo();
  const { string, required, number, date, list } = fields(input);
  const id = string("id");
  const today = dateKey();
  return db.$transaction(async tx => {
    switch (action) {
      case "setPlantSort": {
        const sort = string("sort");
        if (!["stage", "youngest", "oldest", "custom"].includes(sort)) throw new Error("Choose a plant order.");
        return tx.$executeRaw`UPDATE "Workspace" SET "plantSort" = ${sort} WHERE "id" = 'local'`;
      }
      case "reorderPlants": {
        const archived = input.archived === true;
        const ids = list("ids");
        const plants = await tx.plant.findMany({ where: { archived }, select: { id: true } });
        if (ids.length !== plants.length || plants.some(plant => !ids.includes(plant.id))) throw new Error("Plant list changed. Refresh and try again.");
        for (const [index, plantId] of ids.entries()) await tx.$executeRaw`UPDATE "Plant" SET "manualOrder" = ${index} WHERE "id" = ${plantId}`;
        return tx.$executeRaw`UPDATE "Workspace" SET "plantSort" = 'custom' WHERE "id" = 'local'`;
      }
      case "deletePlant": {
        if (!id) throw new Error("Choose a plant to delete.");
        const plant = await tx.plant.findUnique({ where: { id }, include: { node: { include: { children: true, projects: true } } } });
        if (!plant) throw new Error("This plant could not be found.");
        const projectCount = await tx.project.count({ where: { OR: [{ motherId: id }, { fatherId: id }] } });
        if (projectCount || plant.node?.children.length || plant.node?.projects.length) {
          throw new Error("This plant is linked to a breeding project or genetic descendant. Remove those links before deleting it.");
        }
        return tx.plant.delete({ where: { id } });
      }
      case "strain": {
        const harvestMin = number("harvestMin", true);
        const harvestMax = number("harvestMax", true);
        if ((harvestMin === null) !== (harvestMax === null)) throw new Error("Enter both ends of the strain harvest range.");
        if (harvestMin !== null && harvestMax !== null && harvestMin > harvestMax) throw new Error("The maximum harvest days must be at least the minimum.");
        const data = { name: required("name", "a strain name"), breeder: string("breeder"), generation: string("generation"), description: string("description"), harvestMin, harvestMax, demo: false };
        if (id) return tx.strain.update({ where: { id }, data });
        return tx.strain.create({ data: { ...data, node: { create: {} } } });
      }
      case "space": {
        const data = { name: required("name", "a space name"), description: string("description"), dimensions: string("dimensions"), equipment: string("equipment"), environment: string("environment"), demo: false };
        if (id) return tx.space.update({ where: { id }, data });
        return tx.space.create({ data });
      }
      case "plant": {
        const quantity = id ? 1 : Number(input.quantity ?? 1);
        if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100) throw new Error("Create between 1 and 100 plants at a time.");
        const batchId = absent(string("batchId"));
        const batch = batchId ? await tx.batch.findUniqueOrThrow({ where: { id: batchId } }) : null;
        const strainId = batch?.strainId ?? required("strainId", "a strain");
        const strain = await tx.strain.findUniqueOrThrow({ where: { id: strainId } });
        const nodeWithParents = await tx.geneticNode.findUnique({ where: { strainId }, include: { parents: { where: { role: { in: ["Maternal", "Paternal"] } }, include: { parent: { include: { strain: true } } } } } });
        const linkedParents = nodeWithParents?.parents.flatMap(edge => edge.parent.strain ? [edge.parent.strain] : []) || [];
        const parents = linkedParents.length ? linkedParents : await tx.strain.findMany({ where: { name: { in: knownStrainParents[strain.name] || [] } } });
        const stage = string("stage") || "Germinating";
        if (!stages.includes(stage)) throw new Error("Choose a valid cultivation stage.");
        const germination = date("germination");
        const sprout = date("sprout");
        const harvested = date("harvested");
        const durationMin = number("durationMin", true);
        const durationMax = number("durationMax", true);
        if (durationMin !== null && durationMax !== null && durationMin > durationMax) throw new Error("The maximum duration must be at least the minimum duration.");
        const archived = Boolean(input.archived) || Boolean(harvested) || ["Harvested", "Archived"].includes(stage);
        const data = {
          name: required("name", "a plant name"), code: required("code", "a plant identifier"), strainId,
          batchId, breeder: string("breeder"), lifecycle: string("lifecycle") || "Photoperiod", seedType: string("seedType") || "Feminized",
          sex: string("sex") || "Unknown", germination, sprout, flowering: date("flowering"),
          harvestFrom: date("harvestFrom"), harvestTo: date("harvestTo"), durationMin, durationMax, harvested,
          stage: harvested ? "Harvested" : plantStage({ stage, sprout }), container: string("container"), medium: string("medium"), notes: string("notes"), tags: string("tags"), archived, demo: false,
        };
        const chronology = [data.germination, data.sprout, data.flowering, data.harvested].filter(Boolean);
        if (chronology.some((value, index) => index > 0 && value < chronology[index - 1])) throw new Error("Germination, sprouting, flowering and harvest dates must be in chronological order.");
        const window = harvestWindow(data, strain, parents);
        if (data.harvestTo && !window.from) throw new Error("Enter the start of the estimated harvest window.");
        if (window.from && window.to && window.from > window.to) throw new Error("The harvest window end must follow its start.");
        const origin = await tx.geneticNode.findUniqueOrThrow({ where: batchId ? { batchId } : { strainId } });
        const spaceId = archived ? "" : string("spaceId");
        const moved = date("moved") || today;
        const usedNames = new Set((await tx.plant.findMany({ select: { name: true } })).map(row => row.name));
        const usedCodes = new Set((await tx.plant.findMany({ select: { code: true } })).map(row => row.code));
        let nextName = data.name;
        let nextCode = data.code;
        let firstPlant = null;
        for (let index = 0; index < quantity; index++) {
          if (index) {
            nextName = nextPlantName(nextName, usedNames);
            nextCode = nextPlantCode(nextCode, usedCodes);
          }
          const plant = id ? await tx.plant.update({ where: { id }, data }) : await tx.plant.create({ data: { ...data, name: nextName, code: nextCode, node: { create: {} } } });
          firstPlant ??= plant;
          usedNames.add(nextName);
          usedCodes.add(nextCode);
          const node = await tx.geneticNode.findUniqueOrThrow({ where: { plantId: plant.id } });
          await updateAncestry(tx, node.id, [{ role: "Origin", parentId: origin.id }]);
          const current = id ? await tx.assignment.findFirst({ where: { plantId: plant.id, to: null } }) : null;
          if (spaceId !== (current?.spaceId ?? "")) {
            const end = archived && harvested ? harvested : moved;
            if (current && end < current.from) throw new Error("The transfer or harvest date precedes the current location assignment.");
            if (current) await tx.assignment.update({ where: { id: current.id }, data: { to: end } });
            if (spaceId) await tx.assignment.create({ data: { plantId: plant.id, spaceId, from: moved } });
          }
          if (!id && batchId && input.deduct) await addInventory(tx, batchId, "Planted", 1, data.germination || today, "", plant.id);
        }
        return firstPlant;
      }
      case "batch": {
        const strainId = required("strainId", "a strain");
        const projectId = absent(string("projectId"));
        const old = id ? await tx.batch.findUniqueOrThrow({ where: { id } }) : null;
        if (old && old.projectId !== null && old.projectId !== projectId) throw new Error("This batch already belongs to a breeding project.");
        const project = projectId ? await tx.project.findUniqueOrThrow({ where: { id: projectId } }) : null;
        if (old && old.strainId !== strainId && await tx.plant.count({ where: { batchId: id } })) throw new Error("This batch has plants linked to its current strain.");
        const original = number("original", true) ?? number("quantity", true) ?? 0;
        const quantity = number("quantity", true) ?? original;
        if (!id && quantity > original) throw new Error("Available seeds cannot exceed the quantity originally acquired.");
        const data = { strainId, breeder: string("breeder"), lineage: string("lineage"), generation: string("generation") || project?.generation || "", seedType: string("seedType") || "Feminized",
          lifecycle: string("lifecycle") || "Photoperiod", includeInCount: input.includeInCount !== false, acquired: date("acquired"), storage: string("storage"), source: string("source"), notes: string("notes"), tags: string("tags"), projectId, demo: false };
        const batch = id ? await tx.batch.update({ where: { id }, data }) : await tx.batch.create({ data: { ...data, original, node: { create: {} } } });
        const node = await tx.geneticNode.findUniqueOrThrow({ where: { batchId: batch.id } });
        const strain = await tx.geneticNode.findUniqueOrThrow({ where: { strainId } });
        await updateAncestry(tx, node.id, [{ role: "Origin", parentId: strain.id }]);
        if (project) await setBatchParents(tx, batch.id, project);
        if (!id && original) {
          await addInventory(tx, batch.id, project ? "Produced" : "Acquired", original, data.acquired || today, "Initial quantity");
          if (original > quantity) {
            await tx.batch.update({ where: { id: batch.id }, data: { quantity } });
            await tx.inventory.create({ data: { batchId: batch.id, type: "Opening adjustment", delta: quantity - original, date: data.acquired || today, notes: "Seeds already unavailable when this batch was recorded." } });
          }
        }
        return batch;
      }
      case "inventory": return addInventory(tx, required("batchId", "a seed batch"), required("type", "an activity"), number("amount", true) ?? 0, date("date") || today, string("notes"));
      case "journal": {
        const category = string("category") || "General observations";
        if (!categories.includes(category)) throw new Error("Choose a valid journal category.");
        const plantIds = list("plantIds");
        if (category === "Watering" && !plantIds.length) throw new Error("Select at least one plant to mark as watered.");
        const wateringDays = category === "Watering" && !id ? number("nextWateringDays") : null;
        if (category === "Watering" && !id && (wateringDays === null || wateringDays < 0.5 || wateringDays > 7 || !Number.isInteger(wateringDays * 2))) throw new Error("Choose a next watering check-in from 0.5 to 7 days.");
        const wateringDate = wateringDays === null ? "" : shiftWateringTime(date("date") || today, wateringDays);
        const plantsForTitle = category === "Watering" ? await tx.plant.findMany({ where: { id: { in: plantIds } }, select: { id: true, name: true } }) : [];
        if (category === "Watering" && plantsForTitle.length !== plantIds.length) throw new Error("One of the selected plants could not be found.");
        const wateringTitle = plantsForTitle.length === 1 ? `Watered ${plantsForTitle[0].name}` : `Watered ${plantsForTitle.length} plants`;
        const data = { title: category === "Watering" ? wateringTitle : required("title", "an entry title"), date: date("date") || today, category, spaceId: absent(string("spaceId")), notes: string("notes"), tags: string("tags"),
          temperature: number("temperature"), humidity: number("humidity"), ph: number("ph"), volume: number("volume"), measurements: string("measurements"), demo: false };
        const plants = plantIds.map(plantId => ({ plantId }));
        if (id) return tx.journal.update({ where: { id }, data: { ...data, plants: { deleteMany: {}, create: plants }, photos: { create: photos } } });
        const entry = await tx.journal.create({ data: { ...data, plants: { create: plants }, photos: { create: photos } } });
        if (category === "Watering") {
          const active = await tx.reminder.findMany({ where: { done: false } });
          const replaced = active.filter(row => plantIds.includes(wateringReminderPlantId(row.notes) || "")).map(row => row.id);
          if (replaced.length) await tx.reminder.updateMany({ where: { id: { in: replaced } }, data: { done: true } });
          await tx.reminder.createMany({ data: plantsForTitle.map(plant => ({ title: `Does ${plant.name} need water?`, date: wateringDate, notes: wateringReminderPrefix + plant.id })) });
        }
        return entry;
      }
      case "project": {
        const motherId = absent(string("motherId")), fatherId = absent(string("fatherId"));
        const motherProjectId = motherId ? null : absent(string("motherProjectId")) || await resolveNamedProject(tx, string("motherName"), id);
        const fatherProjectId = fatherId ? null : absent(string("fatherProjectId")) || await resolveNamedProject(tx, string("fatherName"), id);
        const name = required("name", "a project name");
        const matchingStrains = id || string("strainId") ? [] : (await tx.strain.findMany({ select: { id: true, name: true } }))
          .filter(strain => strain.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase());
        const strainId = absent(string("strainId")) || (matchingStrains.length === 1 ? matchingStrains[0].id : null);
        const data = { name, strainId, description: string("description"), motherId, fatherId, motherProjectId, fatherProjectId, motherName: motherId || motherProjectId ? "" : string("motherName"), fatherName: fatherId || fatherProjectId ? "" : string("fatherName"),
          generation: string("generation"), started: date("started"), crossed: date("crossed"), completed: date("completed"), status: string("status") || "Planned", notes: string("notes"), demo: false };
        const linkedNodes = list("nodeIds").map(nodeId => ({ nodeId }));
        const links = list("relatedIds").filter(toId => toId !== id).map(toId => ({ toId }));
        const project = id ? await tx.project.update({ where: { id }, data }) : await tx.project.create({ data });
        await validateProjectLineage(tx);
        await tx.project.update({ where: { id: project.id }, data: { nodes: { deleteMany: {}, create: linkedNodes }, related: { deleteMany: {}, create: links } } });
        for (const batch of await tx.batch.findMany({ where: { projectId: project.id } })) await setBatchParents(tx, batch.id, project);
        return project;
      }
      case "projectParents": {
        if (!id) throw new Error("Choose a breeding project.");
        const motherId = absent(string("motherId")), fatherId = absent(string("fatherId"));
        const motherProjectId = motherId ? null : absent(string("motherProjectId")) || await resolveNamedProject(tx, string("motherName"), id);
        const fatherProjectId = fatherId ? null : absent(string("fatherProjectId")) || await resolveNamedProject(tx, string("fatherName"), id);
        const project = await tx.project.update({ where: { id }, data: { motherId, fatherId, motherProjectId, fatherProjectId, motherName: motherId || motherProjectId ? "" : string("motherName"), fatherName: fatherId || fatherProjectId ? "" : string("fatherName"), demo: false } });
        await validateProjectLineage(tx);
        for (const batch of await tx.batch.findMany({ where: { projectId: id } })) await setBatchParents(tx, batch.id, project);
        return project;
      }
      case "projectDescendants": {
        if (!id) throw new Error("Choose a breeding project.");
        const maternal = new Set(list("maternalDescendantIds"));
        const paternal = new Set(list("paternalDescendantIds"));
        if (maternal.has(id) || paternal.has(id)) throw new Error("A project cannot be its own descendant.");
        const projects = await tx.project.findMany();
        for (const childId of new Set([...maternal, ...paternal])) if (!projects.some(project => project.id === childId)) throw new Error("Choose an existing descendant project.");
        for (const child of projects) {
          if (child.id === id) continue;
          const updates: Prisma.ProjectUncheckedUpdateInput = {};
          if (maternal.has(child.id)) Object.assign(updates, { motherId: null, motherProjectId: id, motherName: "" });
          else if (child.motherProjectId === id) Object.assign(updates, { motherProjectId: null, motherName: "" });
          if (paternal.has(child.id)) Object.assign(updates, { fatherId: null, fatherProjectId: id, fatherName: "" });
          else if (child.fatherProjectId === id) Object.assign(updates, { fatherProjectId: null, fatherName: "" });
          if (Object.keys(updates).length) {
            const updated = await tx.project.update({ where: { id: child.id }, data: updates });
            for (const batch of await tx.batch.findMany({ where: { projectId: child.id } })) await setBatchParents(tx, batch.id, updated);
          }
        }
        await validateProjectLineage(tx);
        return tx.project.findUniqueOrThrow({ where: { id } });
      }
      case "milestone": {
        const data = { projectId: required("projectId", "a project"), title: required("title", "a milestone title"), date: date("date") || today, notes: string("notes"), demo: false };
        if (id) return tx.milestone.update({ where: { id }, data });
        return tx.milestone.create({ data });
      }
      case "ancestry": {
        const childId = required("childId", "a child record");
        const node = await tx.geneticNode.findUniqueOrThrow({ where: { id: childId } });
        if (node.batchId && (await tx.batch.findUnique({ where: { id: node.batchId } }))?.projectId) throw new Error("Edit parent plants on the linked breeding project.");
        return updateAncestry(tx, childId, [{ role: "Maternal", parentId: absent(string("motherId")) }, { role: "Paternal", parentId: absent(string("fatherId")) }]);
      }
      case "reminder": {
        const existing = id ? await tx.reminder.findUnique({ where: { id } }) : null;
        if (existing && germinationReminderPlantId(existing.notes)) return tx.reminder.update({ where: { id }, data: { done: Boolean(input.done) } });
        const repeating = Boolean(input.repeatEnabled) && !wateringReminderPlantId(existing?.notes || "");
        const repeatDays = repeating ? number("repeatDays", true) : 0;
        const repeatCount = repeating ? number("repeatCount", true) : 0;
        if (repeatDays === null || repeatDays < 1 || repeatCount === null || repeatCount < 1) throw new Error("Enter a positive number of days and repeats.");
        const dueDate = date("date") || today;
        const completing = Boolean(input.done) && !existing?.done;
        const advance = completing && repeatCount > 0;
        const data = { title: required("title", "a reminder title"), date: advance ? shiftDate(dueDate.slice(0, 10) > today ? dueDate : today, repeatDays) + dueDate.slice(10) : dueDate, notes: existing && wateringReminderPlantId(existing.notes) ? existing.notes : string("notes"), done: Boolean(input.done) && !advance, demo: false };
        const reminder = id ? await tx.reminder.update({ where: { id }, data }) : await tx.reminder.create({ data });
        await tx.$executeRaw`UPDATE "Reminder" SET "repeatDays" = ${repeatDays}, "repeatCount" = ${repeatCount - (advance ? 1 : 0)} WHERE "id" = ${reminder.id}`;
        return reminder;
      }
      case "toggleReminder": {
        const reminder = await tx.reminder.findUniqueOrThrow({ where: { id } });
        const repeats = await tx.$queryRaw<{ repeatDays: number; repeatCount: number }[]>`SELECT "repeatDays", "repeatCount" FROM "Reminder" WHERE "id" = ${id}`;
        if (Boolean(input.done) && !reminder.done && repeats[0]?.repeatDays > 0 && repeats[0]?.repeatCount > 0) {
          const base = reminder.date.slice(0, 10) > today ? reminder.date : today;
          const nextDate = shiftDate(base, repeats[0].repeatDays) + reminder.date.slice(10);
          await tx.$executeRaw`UPDATE "Reminder" SET "date" = ${nextDate}, "repeatCount" = "repeatCount" - 1, "demo" = false WHERE "id" = ${id}`;
          return tx.reminder.findUniqueOrThrow({ where: { id } });
        }
        return tx.reminder.update({ where: { id }, data: { done: Boolean(input.done), demo: false } });
      }
      case "deleteReminder": {
        if (!id) throw new Error("Choose a reminder to delete.");
        const reminder = await tx.reminder.findUniqueOrThrow({ where: { id } });
        if (germinationReminderPlantId(reminder.notes)) throw new Error("This reminder follows its plant. Edit the plant to remove it.");
        return tx.reminder.delete({ where: { id } });
      }
      case "rescheduleReminder": {
        const nextDate = date("date");
        if (!nextDate || nextDate.slice(0, 10) <= today) throw new Error("Choose a future date to check again.");
        const reminder = await tx.reminder.findUniqueOrThrow({ where: { id } });
        if (!wateringReminderPlantId(reminder.notes) || reminder.done) throw new Error("This watering check-in is no longer active.");
        return tx.reminder.update({ where: { id }, data: { date: nextDate, demo: false } });
      }
      case "theme": return tx.workspace.update({ where: { id: "local" }, data: { theme: string("theme") === "light" ? "light" : "dark" } });
      case "photo": return tx.photo.update({ where: { id }, data: { caption: string("caption"), date: date("date") || today, demo: false } });
      default: throw new Error("Unknown workspace action.");
    }
  }, { timeout: action === "plant" && !id ? 30000 : 12000 });
}
