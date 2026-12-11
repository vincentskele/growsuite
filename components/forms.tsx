"use client";
import { Camera, Plus, X } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { categories, dateKey, harvestWindow, parentStrainsForStrain, plantStage, strainHarvestCycle, stages, transactionTypes } from "@/lib/domain";
import { nodeRecord, strainName, useWorkspace, type WorkspaceForm } from "./state";
import { Button } from "./ui/button";

type Choice = [string, string];
type Field = { name: string; label: string; type?: string; choices?: Choice[]; required?: boolean; wide?: boolean; hint?: string };
const F = (name: string, label: string, options: Omit<Field, "name" | "label"> = {}): Field => ({ name, label, ...options });
const choices = (values: string[]): Choice[] => values.map(value => [value, value]);
const dates = (entries: Choice[]) => entries.map(([name, label]) => F(name, label, { type: "date" }));
const texts = (entries: Choice[]) => entries.map(([name, label]) => F(name, label));
const notes = (name = "notes", label = "Notes") => F(name, label, { type: "textarea", wide: true });
const lifecycle = F("lifecycle", "Flowering type", { choices: choices(["Photoperiod", "Autoflower"]) });
const seedType = F("seedType", "Seed type", { choices: choices(["Feminized", "Regular"]) });
const tags = F("tags", "Tags", { wide: true, hint: "Separate tags with commas." });

export function Dialog({ title, children, close, wide = false }: { title: string; children: ReactNode; close: () => void; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);
  return <dialog ref={dialog} className={`dialog ${wide ? "dialog-wide" : ""}`} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="dialog-frame"><header className="dialog-header"><h2 id={titleId}>{title}</h2><Button aria-label="Close dialog" size="icon" variant="ghost" onClick={close}><X size={21} /></Button></header>{children}</div>
  </dialog>;
}

export function RecordForm({ form, close }: { form: WorkspaceForm; close: () => void }) {
  const { data, today, mutate, go, open } = useWorkspace();
  const { kind, id } = form;
  const recordTable = { strain: data.strains, plant: data.plants, batch: data.batches, space: data.spaces, journal: data.journal, project: data.projects, projectParents: data.projects, projectDescendants: data.projects, reminder: data.reminders, photo: data.photos, milestone: data.milestones } as Record<string, { id: string }[]>;
  const record = recordTable[kind]?.find(row => row.id === id);
  const plantOptions: Choice[] = data.plants.map(plant => [plant.id, `${plant.name} · ${plant.code}`]);
  const spaceOptions: Choice[] = data.spaces.map(space => [space.id, space.name]);
  const strainOptions: Choice[] = data.strains.map(strain => [strain.id, strain.name]);
  const batchOptions: Choice[] = data.batches.map(batch => [batch.id, `${strainName(data, batch.strainId)} · ${batch.generation || "Batch"} · ${batch.acquired || batch.id.slice(0, 7)}`]);
  const projectOptions: Choice[] = data.projects.filter(item => item.id !== id).map(project => [project.id, project.name]);
  const nodeOptions: Choice[] = data.nodes.filter(node => node.id !== form.defaults?.childId).map(node => {
    const item = nodeRecord(data, node.id);
    return [node.id, item ? `${item.label} · ${item.kind}${item.sub ? " · " + item.sub : ""}` : node.id];
  });
  const tabs: Record<string, string> = { plant: "plants", batch: "seeds", space: "spaces", journal: "journal", project: "projects", projectParents: "projects", projectDescendants: "projects", strain: "strains" };
  const blank = {
    plant: { stage: "Germinating", lifecycle: "Photoperiod", seedType: "Feminized", sex: "Unknown", germination: today, moved: today, quantity: 1 },
    batch: { lifecycle: "Photoperiod", seedType: "Feminized", acquired: today, includeInCount: true },
    journal: { category: "General observations", date: today + "T" + new Date().toTimeString().slice(0, 5) },
    milestone: { date: today }, reminder: { date: today }, inventory: { date: today, amount: 1, type: "Acquired" },
    upload: { date: today }, project: { started: today, status: "Planned" },
  } as Record<string, Record<string, unknown>>;
  const strainDefaults = (strainId: unknown) => {
    const strain = data.strains.find(row => row.id === strainId);
    if (!strain) return {};
    if (strain.name === "Sunset Surfin'" && strain.breeder === "Sweet Funky Breeze Seeds") {
      return { breeder: strain.breeder, lifecycle: "Photoperiod", seedType: "Regular", lineage: "Gelato Cake × Fleetwood Mmmac" };
    }
    return { breeder: strain.breeder, ...(strain.breeder === "Mephisto Genetics" ? { lifecycle: "Autoflower" } : {}) };
  };
  const links: Record<string, unknown> = {
    ...(kind === "plant" && id ? { spaceId: data.assignments.find(row => row.plantId === id && !row.to)?.spaceId } : {}),
    ...(kind === "project" && id ? { nodeIds: data.projectNodes.filter(row => row.projectId === id).map(row => row.nodeId), relatedIds: data.projectLinks.filter(row => row.fromId === id).map(row => row.toId) } : {}),
    ...(kind === "projectDescendants" && id ? { maternalDescendantIds: data.projects.filter(row => row.motherProjectId === id).map(row => row.id), paternalDescendantIds: data.projects.filter(row => row.fatherProjectId === id).map(row => row.id) } : {}),
    ...(kind === "journal" && id ? { plantIds: data.journalPlants.filter(row => row.journalId === id).map(row => row.plantId) } : {}),
  };
  const [values, setValues] = useState<Record<string, unknown>>(() => ({ ...blank[kind], ...strainDefaults(form.defaults?.strainId), ...record, ...links, ...form.defaults, ...(kind === "reminder" ? { repeatEnabled: Boolean(record && "repeatCount" in record && record.repeatCount) } : {}) }));
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [addingStrain, setAddingStrain] = useState(false);
  const [newStrainName, setNewStrainName] = useState("");
  const [newStrainBreeder, setNewStrainBreeder] = useState("");
  const [savingStrain, setSavingStrain] = useState(false);
  const normalizeStrain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const matchingStrain = data.strains.find(strain => normalizeStrain(strain.name) === normalizeStrain(newStrainName) && newStrainName.trim());
  const currentBatch = data.batches.find(batch => batch.id === values.batchId);
  const batchStrain = currentBatch ? strainName(data, currentBatch.strainId) : "";
  const selectedStrain = data.strains.find(strain => strain.id === (currentBatch?.strainId || values.strainId));
  const estimate = kind === "plant" ? harvestWindow({
    harvestFrom: String(values.harvestFrom || ""), harvestTo: String(values.harvestTo || ""),
    flowering: String(values.flowering || ""), sprout: String(values.sprout || ""), germination: String(values.germination || ""),
    durationMin: values.durationMin === "" || values.durationMin == null ? null : Number(values.durationMin),
    durationMax: values.durationMax === "" || values.durationMax == null ? null : Number(values.durationMax),
  }, selectedStrain, selectedStrain ? parentStrainsForStrain(data, selectedStrain.id) : []) : null;
  const strainEstimate = kind === "strain" ? strainHarvestCycle({
    id: String(values.id || ""), name: String(values.name || ""), description: String(values.description || ""), breeder: String(values.breeder || ""),
    harvestMin: values.harvestMin === "" || values.harvestMin == null ? null : Number(values.harvestMin),
    harvestMax: values.harvestMax === "" || values.harvestMax == null ? null : Number(values.harvestMax),
  }, id ? parentStrainsForStrain(data, id) : []) : null;
  const labels: Record<string, string> = { plant: "plant", batch: "seed batch", strain: "strain", journal: "journal entry", space: "growing space", project: "breeding project", reminder: "reminder", milestone: "milestone", photo: "photograph" };
  const fieldMap: Record<string, Field[]> = {
    strain: [F("name", "Strain name", { required: true }), F("breeder", "Breeder"), F("generation", "Generation"), F("harvestMin", "Harvest from (days)", { type: "number", hint: "Days from sprout. Leave both blank to use published or parent estimates." }), F("harvestMax", "Harvest to (days)", { type: "number" }), notes("description", "Description")],
    plant: [
      F("name", "Plant name / phenotype", { required: true }), F("code", "Plant identifier", { required: true, hint: "A unique label such as BD-007." }),
      ...(!id ? [F("quantity", "Number of plants", { type: "number", required: true, hint: "Create up to 100 plants. Additional plants get numbered names and identifiers." })] : []),
      F("batchId", "Seed batch", { choices: batchOptions }),
      ...(currentBatch ? [F("derivedStrain", "Strain", { hint: "Inherited from the selected seed batch." })] : [F("strainId", "Strain", { choices: strainOptions, required: true })]),
      ...(!id && currentBatch ? [F("deduct", "Deduct one seed per plant from this batch", { type: "checkbox", wide: true })] : []),
      F("breeder", "Breeder"), F("stage", "Cultivation stage", { choices: choices(stages), hint: "Germinating changes to Seedling when a sprout date is entered." }),
      F("sex", "Sex", { choices: choices(["Unknown", "Female", "Male", "Intersex"]) }), lifecycle, seedType,
      F("spaceId", "Growing space", { choices: spaceOptions }), F("moved", id ? "Location change date" : "Growing space assignment date", { type: "date", hint: "Used when assigning this plant to a growing space." }),
      ...texts([["container", "Container size"], ["medium", "Growing medium"]]),
      ...dates([["germination", "Germination date"], ["sprout", "Sprout date"], ["flowering", "Flowering start"], ["harvested", "Actual harvest date"], ["harvestFrom", "Estimated harvest start"], ["harvestTo", "Estimated harvest end"]]),
      F("durationMin", "Minimum flowering days", { type: "number", hint: "Calculated from flowering start when supplied." }),
      F("durationMax", "Maximum flowering days", { type: "number" }),
      notes(), tags, F("archived", "Archive plant", { type: "checkbox", wide: true }),
    ],
    batch: [
      F("strainId", "Strain", { choices: strainOptions, required: true }), F("breeder", "Breeder"), F("generation", "Generation"), F("lineage", "Lineage"),
      lifecycle, seedType, F("projectId", "Breeding project", { choices: projectOptions }), F("acquired", "Acquisition / production date", { type: "date" }),
      ...(!id ? [F("original", "Original quantity", { type: "number" }), F("quantity", "Available quantity", { type: "number", hint: "Defaults to the original quantity." })] : []),
      F("includeInCount", "Include this batch in seed count", { type: "checkbox", wide: true, hint: "Turn off for bred or other batches you want to track without adding them to vault totals." }),
      ...texts([["storage", "Storage location"], ["source", "Source"]]), notes(), tags,
    ],
    inventory: [F("type", "Activity", { choices: choices(transactionTypes), required: true }), F("amount", "Quantity", { type: "number", required: true }), F("date", "Date", { type: "date" }), notes()],
    space: [F("name", "Space name", { required: true }), F("dimensions", "Dimensions"), notes("description", "Description"), notes("equipment", "Equipment records"), notes("environment", "Environmental observations")],
    journal: values.category === "Watering" ? [
      F("plantIds", "Plants watered", { type: "multi", choices: plantOptions, wide: true }),
      F("date", "When", { type: "datetime-local", required: true }),
      ...(!id ? [F("nextWateringDays", "Next watering check-in", { choices: Array.from({ length: 14 }, (_, index) => { const days = (index + 1) / 2; return [String(days), `${days} ${days === 1 ? "day" : "days"}`] as Choice; }), required: true, wide: true, hint: "When do you think they’ll need water again? GrowSuite will check in after this interval." })] : []),
      F("volume", "Water volume (L), optional", { type: "decimal" }),
      notes("notes", "Notes, optional"),
    ] : [
      F("title", "Entry title", { required: true, wide: true }), F("date", "Date and time", { type: "datetime-local", required: true }), F("category", "Category", { choices: choices(categories), required: true }),
      F("spaceId", "Growing space", { choices: spaceOptions, wide: true }), F("plantIds", "Plants", { type: "multi", choices: plantOptions, wide: true }),
      notes(), F("temperature", "Temperature °C", { type: "decimal" }), F("humidity", "Humidity %", { type: "decimal" }),
      F("ph", "pH", { type: "decimal" }), F("volume", "Water volume (L)", { type: "decimal" }), F("measurements", "Other measurements", { wide: true }), tags,
      ...(!id ? [F("files", "Photographs", { type: "file", wide: true })] : []),
    ],
    project: [
      F("name", "Project name", { required: true }), F("strainId", "Associated strain", { choices: strainOptions, hint: "Strain photographs also appear in this project's gallery." }), F("generation", "Generation"), F("motherId", "Maternal plant", { choices: plantOptions }), F("motherProjectId", "Or maternal breeding project", { choices: projectOptions }), F("motherName", "Or historical maternal plant name"), F("fatherId", "Paternal plant", { choices: plantOptions }), F("fatherProjectId", "Or paternal breeding project", { choices: projectOptions }), F("fatherName", "Or historical paternal plant name"),
      F("status", "Status", { choices: choices(["Planned", "In progress", "Completed", "On hold", "Archived"]) }),
      ...dates([["started", "Start date"], ["crossed", "Cross date"], ["completed", "Completion date"]]),
      notes("description", "Project description"), notes("notes", "Observations"),
      F("nodeIds", "Associated genetic records", { type: "multi", choices: nodeOptions, wide: true }),
      F("relatedIds", "Related projects", { type: "multi", choices: projectOptions, wide: true }),
    ],
    projectParents: [F("motherId", "Maternal plant", { choices: plantOptions }), F("motherProjectId", "Or maternal breeding project", { choices: projectOptions }), F("motherName", "Or historical maternal plant name"), F("fatherId", "Paternal plant", { choices: plantOptions }), F("fatherProjectId", "Or paternal breeding project", { choices: projectOptions }), F("fatherName", "Or historical paternal plant name")],
    projectDescendants: [F("maternalDescendantIds", "Projects with this as maternal parent", { type: "multi", choices: projectOptions, wide: true }), F("paternalDescendantIds", "Projects with this as paternal parent", { type: "multi", choices: projectOptions, wide: true })],
    milestone: [F("title", "Milestone title", { required: true }), F("date", "Date", { type: "date" }), notes()],
    ancestry: [F("motherId", "Maternal parent", { choices: nodeOptions, wide: true }), F("fatherId", "Paternal parent", { choices: nodeOptions, wide: true })],
    reminder: record && "kind" in record && record.kind === "Germination" ? [F("done", "Completed", { type: "checkbox", wide: true })] : [F("title", "Reminder title", { required: true }), F("date", "Due date", { type: record && "kind" in record && record.kind === "Watering" ? "datetime-local" : "date", required: true }), notes(), ...(record && "kind" in record && record.kind === "Watering" ? [] : [F("repeatEnabled", "Repeat reminder", { type: "checkbox", wide: true }), ...(values.repeatEnabled ? [F("repeatDays", "Days between repeats", { type: "number", required: true }), F("repeatCount", "Number of repeats", { type: "number", required: true, hint: "Additional reminders after the first. Completing one schedules the next." })] : [])]), F("done", "Completed", { type: "checkbox", wide: true })],
    upload: [F("files", "Photographs", { type: "file", required: true, wide: true }), F("date", "Photo date", { type: "date" }), F("caption", "Caption")],
    photo: [F("date", "Photo date", { type: "date" }), F("caption", "Caption")],
  };

  function photoForm() {
    const formData = new FormData();
    formData.set("date", String(values.date || dateKey()).slice(0, 10));
    formData.set("caption", String(values.caption || ""));
    for (const file of files) formData.append("files", file);
    return formData;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (kind === "journal" && values.category === "Watering" && (!Array.isArray(values.plantIds) || !values.plantIds.length)) {
      setError("Select at least one plant to mark as watered.");
      return;
    }
    setPending(true);
    setError("");
    try {
      if (kind === "upload") {
        const request = photoForm();
        request.set("target", String(values.target));
        request.set("id", String(values.ownerId));
        await mutate("upload", request);
      } else {
        let saved: string | null;
        if (kind === "journal" && files.length) {
          const request = photoForm();
          request.set("action", "journal");
          request.set("values", JSON.stringify({ ...values, id }));
          saved = await mutate(kind, request);
        } else {
          saved = await mutate(kind, { ...values, id });
        }
        if (saved && tabs[kind] && !(kind === "strain" && form.defaults?.returnKind)) go(tabs[kind] as Parameters<typeof go>[0], kind === "plant" && !id && Number(values.quantity || 1) > 1 ? undefined : saved);
        if (kind === "strain" && saved && form.defaults?.returnKind) {
          open({ kind: String(form.defaults.returnKind), id: String(form.defaults.returnId || "") || undefined, defaults: { ...(form.defaults.returnValues as Record<string, unknown>), strainId: saved } });
          return;
        }
      }
      close();
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : "Could not save.");
    } finally {
      setPending(false);
    }
  }

  async function addStrain() {
    const name = newStrainName.trim();
    if (!name) { setError("Enter a strain name."); return; }
    if (matchingStrain) {
      setValues(current => ({ ...current, strainId: matchingStrain.id, ...strainDefaults(matchingStrain.id) }));
      setAddingStrain(false);
      setError("");
      return;
    }
    setSavingStrain(true);
    setError("");
    try {
      const saved = await mutate("strain", { name, breeder: newStrainBreeder.trim() });
      if (!saved) throw new Error("The strain was saved without an identifier.");
      setValues(current => ({ ...current, strainId: saved, breeder: newStrainBreeder.trim(), ...(newStrainBreeder.trim() === "Mephisto Genetics" ? { lifecycle: "Autoflower" } : {}) }));
      setAddingStrain(false);
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : "Could not save the strain.");
    } finally {
      setSavingStrain(false);
    }
  }

  const automaticGermination = kind === "reminder" && record && "kind" in record && record.kind === "Germination";
  const title = automaticGermination ? "Germination reminder" : kind === "journal" && values.category === "Watering" ? (id ? "Edit watering" : "Mark plants watered") : kind === "upload" ? "Upload photographs" : kind === "ancestry" ? "Edit ancestry" : kind === "inventory" ? "Record inventory activity" : kind === "projectParents" ? "Edit project parents" : kind === "projectDescendants" ? "Edit project descendants" : kind === "plant" && form.defaults?.duplicateOf ? "Duplicate plant" : (id ? "Edit " : "Add ") + labels[kind];
  const setValue = (name: string, value: unknown) => setValues(current => ({ ...current, [name]: value, ...(value && ["motherId", "motherProjectId", "motherName"].includes(name) ? Object.fromEntries(["motherId", "motherProjectId", "motherName"].filter(field => field !== name).map(field => [field, ""])) : value && ["fatherId", "fatherProjectId", "fatherName"].includes(name) ? Object.fromEntries(["fatherId", "fatherProjectId", "fatherName"].filter(field => field !== name).map(field => [field, ""])) : {}), ...(name === "strainId" ? strainDefaults(value) : {}), ...(name === "batchId" ? (() => {
    const batch = data.batches.find(row => row.id === value);
    return batch ? { strainId: batch.strainId, seedType: batch.seedType, lifecycle: batch.lifecycle, breeder: batch.breeder } : {};
  })() : {}) }));
  return <Dialog title={title} close={() => { if (!pending) close(); }} wide={(fieldMap[kind]?.length || 0) > 10}>
    <form className="record-form" onSubmit={submit}>
      {automaticGermination && <p className="muted">{String(values.title)} · {String(values.date)}. This date follows the plant’s estimated harvest start. Edit the plant to change it.</p>}
      {kind === "projectDescendants" && <p className="muted">Select existing descendant projects below. Choosing one sets this project as its parent for that side; clearing one removes that parent link.</p>}
      <div className="form-grid">{fieldMap[kind]?.map(field => {
        const value = kind === "plant" && field.name === "stage" ? plantStage({ stage: String(values.stage || "Germinating"), sprout: String(values.sprout || "") }) : kind === "plant" && field.name === "harvestFrom" && !values.harvestFrom ? estimate?.from : kind === "plant" && field.name === "harvestTo" && !values.harvestTo ? estimate?.to : values[field.name];
        const label = field.type === "checkbox" ? null : <span>{field.label}{field.required && <b aria-hidden="true"> *</b>}</span>;
        const width = field.wide ? " field-wide" : "";
        if (field.type === "multi") return <fieldset key={field.name} className={`field multi-field${width}`}><legend>{field.label}</legend><div>
          {field.choices?.length ? field.choices.map(([key, name]) => {
            const selected = Array.isArray(value) ? value as string[] : [];
            return <label key={key}><input type="checkbox" checked={selected.includes(key)} onChange={event => setValue(field.name, event.target.checked ? [...selected, key] : selected.filter(item => item !== key))} />{name}</label>;
          }) : <p className="muted">No records available.</p>}
        </div></fieldset>;
        return <div key={field.name} className={`field${width}`}><label>
          {label}
          {field.name === "derivedStrain" ? <input value={batchStrain} readOnly /> : field.type === "checkbox" ?
            <span className="checkbox-row"><input type="checkbox" checked={Boolean(value)} onChange={e => setValue(field.name, e.target.checked)} />{field.label}</span> :
            field.type === "file" ? <span className="file-picker"><Camera size={19} /><span>{files.length ? `${files.length} photo${files.length > 1 ? "s" : ""} selected` : "Choose photographs"}</span><input type="file" accept="image/*" multiple required={field.required && !files.length} onChange={e => setFiles(Array.from(e.target.files || []))} /></span> :
            field.choices ? <select value={String(value ?? "")} onChange={e => setValue(field.name, e.target.value)} required={field.required}>
              <option value="">{field.required ? "Select an option" : "None / unknown"}</option>
              {field.choices.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select> : field.type === "textarea" ? <textarea value={String(value ?? "")} onChange={e => setValue(field.name, e.target.value)} rows={3} /> :
            <input required={field.required} type={field.type === "decimal" ? "number" : field.type || "text"} min={field.name === "quantity" || field.name === "repeatDays" || field.name === "repeatCount" ? 1 : field.type === "number" ? 0 : undefined} max={field.name === "quantity" ? 100 : undefined} step={field.type === "decimal" ? "any" : undefined} value={field.type === "datetime-local" && typeof value === "string" && value.length === 10 ? value + "T00:00" : String(value ?? "")} onChange={e => setValue(field.name, e.target.value)} />}
          {field.hint && <small>{field.hint}</small>}
          {kind === "strain" && field.name === "harvestMax" && strainEstimate && <small>Effective estimate: {strainEstimate.min}–{strainEstimate.max} days · {strainEstimate.source}.</small>}
          {kind === "plant" && field.name === "harvestFrom" && estimate?.source && <small>{estimate.source}. You can edit this date.</small>}
        </label>{field.name === "strainId" && <>
          {!field.choices?.length && <small>No strains are available yet. Add one below to continue.</small>}
          {kind === "batch" && String(values.source || "").includes("freebie") && <small>Select the name printed on your freebie pack, or add it below if it is missing.</small>}
          <button type="button" className="text-button form-inline" onClick={() => { setAddingStrain(current => !current); setNewStrainName(String(values.name || "")); setNewStrainBreeder(String(values.breeder || "")); setError(""); }}><Plus size={14} /> {addingStrain ? "Close strain details" : "Add a strain"}</button>
          {addingStrain && <div className="inline-strain" role="group" aria-label="New strain">
            <label>Strain name<input value={newStrainName} onChange={event => setNewStrainName(event.target.value)} placeholder="Strain name" /></label>
            <label>Breeder<input value={newStrainBreeder} onChange={event => setNewStrainBreeder(event.target.value)} placeholder="Optional" /></label>
            <Button type="button" size="small" disabled={savingStrain} onClick={addStrain}>{savingStrain ? "Saving…" : matchingStrain ? `Use ${matchingStrain.name}` : "Save strain and continue"}</Button>
          </div>}
        </>}</div>;
      })}</div>
      {kind === "projectDescendants" && id && <div className="section-actions">
        <Button type="button" size="small" variant="secondary" onClick={() => open({ kind: "project", defaults: { motherProjectId: id } })}><Plus size={15} /> Add maternal descendant</Button>
        <Button type="button" size="small" variant="secondary" onClick={() => open({ kind: "project", defaults: { fatherProjectId: id } })}><Plus size={15} /> Add paternal descendant</Button>
      </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {confirmDelete && <p className="muted">Delete this reminder and any repeats still scheduled?</p>}
      <footer className="dialog-footer">
        {kind === "reminder" && id && !automaticGermination && <Button type="button" variant="danger" disabled={pending} onClick={async () => {
          if (!confirmDelete) { setConfirmDelete(true); return; }
          setPending(true); setError("");
          try { await mutate("deleteReminder", { id }); close(); }
          catch (exception) { setError(exception instanceof Error ? exception.message : "Could not delete the reminder."); }
          finally { setPending(false); }
        }}>{pending && confirmDelete ? "Deleting…" : confirmDelete ? "Confirm delete" : "Delete reminder"}</Button>}
        <Button type="button" variant="secondary" disabled={pending} onClick={() => { if (confirmDelete) setConfirmDelete(false); else close(); }}>{confirmDelete ? "Keep reminder" : "Cancel"}</Button>
        {!confirmDelete && <Button type="submit" disabled={pending}>{pending ? "Saving…" : kind === "journal" && values.category === "Watering" ? "Mark watered" : kind === "upload" ? "Upload photos" : kind === "projectParents" ? "Save parents" : kind === "projectDescendants" ? "Save descendants" : "Save record"}</Button>}
      </footer>
    </form>
  </Dialog>;
}
