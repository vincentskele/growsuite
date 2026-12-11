"use client";
import { Archive, ArrowLeft, ArrowUpRight, Camera, Copy, Dna, Droplets, FlaskConical, LayoutGrid, List, MapPin, Pencil, Plus, Search, Sprout, Trash2, Wheat } from "lucide-react";
import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import { categories, countedSeeds, dateLabel, daysBetween, harvestWindow, parentStrainsForStrain, plantStage, stages, strainHarvestCycle } from "@/lib/domain";
import { breederImageFor } from "@/lib/breeder-images";
import { Dialog } from "./forms";
import { nextPlantCode, nextPlantName } from "@/lib/plant-naming";
import { BreederReferencePhoto, Empty, Facts, PageTitle, SectionTitle, Stage, Tags } from "./common";
import { JournalRows } from "./overview";
import { nodeRecord, photoUrl, plantSpace, projectPhotos, sortPlants, strainName, useWorkspace, type Photo, type View } from "./state";
import { PlantCardGrid, PlantSortSelect } from "./plant-order";
import { Button } from "./ui/button";

const Pedigree = dynamic(() => import("./genetics").then(module => module.Pedigree));

export function Back({ view, children }: { view: View; children: ReactNode }) {
  const { go } = useWorkspace();
  return <button className="text-button back-button" onClick={() => go(view)}><ArrowLeft size={15} />{children}</button>;
}

function editButton(onClick: () => void) {
  return <Button variant="secondary" onClick={onClick}><Pencil size={16} /> Edit record</Button>;
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return <label className="filter-search"><Search size={17} /><input aria-label={placeholder} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} /></label>;
}
function textMatches(query: string, ...fields: (string | null | undefined)[]) {
  return fields.join(" ").toLowerCase().includes(query.trim().toLowerCase());
}

export function Gallery({ target, ownerId, photos, ageFrom, sourceLabel }: { target: string; ownerId: string; photos: Photo[]; ageFrom?: string; sourceLabel?: (photo: Photo) => string }) {
  const { open, showPhotos } = useWorkspace();
  return <section className="record-section"><SectionTitle actions={<div className="section-actions">
    {photos.length > 1 && <Button size="small" variant="secondary" onClick={() => showPhotos(photos, 0, true, ageFrom)}>Compare</Button>}
    <Button variant="secondary" size="small" onClick={() => open({ kind: "upload", defaults: { target, ownerId } })}><Camera size={15} /> Upload photos</Button>
  </div>}>Photographs</SectionTitle>
    {photos.length ? <div className="gallery-grid">{photos.map((photo, index) => {
      const source = sourceLabel?.(photo);
      return <button className="gallery-photo panel" key={photo.id} onClick={() => showPhotos(photos, index, false, ageFrom)}>
        <img loading="lazy" src={photoUrl(photo)} alt={photo.caption || "Cultivation photograph"} /><span>{source && <small>{source}</small>}{dateLabel(photo.date)}{ageFrom && daysBetween(ageFrom, photo.date) >= 0 ? ` · Day ${daysBetween(ageFrom, photo.date)}` : ""}{photo.caption && <small>{photo.caption}</small>}</span>
      </button>;
    })}</div> : <Empty text="No photographs on this record." />}
  </section>;
}

export function Plants() {
  const { data, today, route, open, go, mutate } = useWorkspace();
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState("");
  const [archived, setArchived] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const plant = data.plants.find(row => row.id === route.id);
  if (plant) {
    const space = plantSpace(data, plant.id);
    const batch = data.batches.find(row => row.id === plant.batchId);
    const node = data.nodes.find(row => row.plantId === plant.id);
    const strain = data.strains.find(row => row.id === plant.strainId);
    const ageFrom = plant.sprout || plant.germination;
    const terminal = plant.harvested || (plant.archived ? data.assignments.find(row => row.plantId === plant.id)?.to : null) || today;
    const age = ageFrom ? Math.max(0, daysBetween(ageFrom, terminal)) : null;
    const firstFlower = plant.flowering ? Math.max(0, daysBetween(plant.flowering, terminal)) : null;
    const journalIds = new Set(data.journalPlants.filter(row => row.plantId === plant.id).map(row => row.journalId));
    const history = data.assignments.filter(row => row.plantId === plant.id);
    const plantPhotos = data.photos.filter(photo => photo.plantId === plant.id || (photo.journalId && journalIds.has(photo.journalId)));
    const referenceName = strain?.name || "";
    const breederImage = breederImageFor(referenceName);
    const strainPhoto = data.photos.find(photo => photo.strainId === plant.strainId);
    const directPhotoCount = data.photos.filter(photo => photo.plantId === plant.id).length;
    const journalLinkCount = data.journalPlants.filter(link => link.plantId === plant.id).length;
    return <><Back view="plants">All plants</Back><PageTitle title={plant.name} subtitle={`${plant.code} · ${strain?.name || "Unknown strain"}`} actions={<>
      {!plant.archived && <Button onClick={() => open({ kind: "journal", defaults: { category: "Watering", plantIds: [plant.id], spaceId: space?.id } })}><Droplets size={16} /> Mark watered</Button>}
      <Button variant="secondary" onClick={() => go("genetics", node?.id)}><Dna size={16} /> Lineage</Button>
      <Button variant="secondary" onClick={() => open({ kind: "plant", defaults: { ...plant, id: undefined, createdAt: undefined, name: nextPlantName(plant.name, data.plants.map(row => row.name)), code: nextPlantCode(plant.code, data.plants.map(row => row.code)), spaceId: space?.id, moved: today, quantity: 1, deduct: false, duplicateOf: plant.id } })}><Copy size={16} /> Duplicate</Button>
      {editButton(() => open({ kind: "plant", id: plant.id }))}
      <Button variant="danger" onClick={() => { setDeleteError(""); setConfirmDelete(true); }}><Trash2 size={16} /> Delete plant</Button></>} />
      {confirmDelete && <Dialog title={`Delete ${plant.name}?`} close={() => { if (!deleting) setConfirmDelete(false); }}>
        <p>This permanently removes this plant, its {directPhotoCount} direct photo{directPhotoCount === 1 ? "" : "s"}, location history, and {journalLinkCount} journal link{journalLinkCount === 1 ? "" : "s"}. Journal entries and seed inventory history remain.</p>
        {deleteError && <p className="form-error" role="alert">{deleteError}</p>}
        <footer className="dialog-footer"><Button variant="secondary" disabled={deleting} onClick={() => setConfirmDelete(false)}>Cancel</Button><Button variant="danger" disabled={deleting} onClick={async () => {
          setDeleting(true);
          setDeleteError("");
          try { await mutate("deletePlant", { id: plant.id }); setConfirmDelete(false); go("plants"); }
          catch (error) { setDeleteError(error instanceof Error ? error.message : "Could not delete this plant."); }
          finally { setDeleting(false); }
        }}>{deleting ? "Deleting…" : "Delete plant"}</Button></footer>
      </Dialog>}
      {!plantPhotos.length && strainPhoto && <figure className="breeder-feature"><img src={photoUrl(strainPhoto)} alt={`Strain reference for ${referenceName}`} /><figcaption>Strain reference photo · <button className="text-button" onClick={() => go("strains", plant.strainId)}>View strain</button></figcaption></figure>}
      {!plantPhotos.length && !strainPhoto && breederImage && <BreederReferencePhoto name={referenceName} />}
      <div className="record-top"><section className="panel record-panel"><SectionTitle actions={<Stage stage={plantStage(plant)} />}>Plant details</SectionTitle>
        <Facts values={[
          ["Age", age === null ? "Unknown" : `${age} days · ${Math.floor(age / 7)}w ${age % 7}d`], ["Days in flower", firstFlower ?? "—"],
          ["Growing space", space ? <button className="text-button" onClick={() => go("spaces", space.id)}>{space.name}</button> : "Unassigned"],
          ["Cultivar", strain ? <button className="text-button" onClick={() => go("strains", strain.id)}>{strain.name}</button> : "—"],
          ["Seed batch", batch ? <button className="text-button" onClick={() => go("seeds", batch.id)}>{strain?.name} {batch.generation}</button> : "—"],
          ["Breeder", plant.breeder || strain?.breeder], ["Flowering type", plant.lifecycle], ["Seed type", plant.seedType], ["Sex", plant.sex],
          ["Container", plant.container], ["Medium", plant.medium], ["Germinated", dateLabel(plant.germination)], ["Sprouted", dateLabel(plant.sprout)],
          ["Flowering start", dateLabel(plant.flowering)], ["Estimated harvest", harvestWindow(plant, strain, parentStrainsForStrain(data, plant.strainId)).text], ["Harvest date", dateLabel(plant.harvested)],
        ]} />
        {plant.notes && <p className="record-notes">{plant.notes}</p>}<Tags value={plant.tags} />
      </section><section className="panel record-panel"><SectionTitle actions={<Button size="small" variant="secondary" onClick={() => open({ kind: "plant", id: plant.id })}><MapPin size={15} /> Move plant</Button>}>Location history</SectionTitle>
        {history.length ? history.map(item => <button className="simple-row" key={item.id} onClick={() => go("spaces", item.spaceId)}><MapPin size={17} /><span><strong>{data.spaces.find(row => row.id === item.spaceId)?.name}</strong><small>{dateLabel(item.from)} – {item.to ? dateLabel(item.to) : "Present"}</small></span></button>) : <Empty text="No location assignments." />}
      </section></div>
      <Gallery photos={plantPhotos} target="plant" ownerId={plant.id} ageFrom={ageFrom} />
      <section className="record-section"><SectionTitle actions={<Button size="small" variant="secondary" onClick={() => open({ kind: "journal", defaults: { plantIds: [plant.id], spaceId: space?.id } })}><Plus size={15} /> Log entry</Button>}>Plant journal</SectionTitle>
        <div className="panel"><JournalRows entries={data.journal.filter(entry => journalIds.has(entry.id))} /></div>
      </section>
      {!plant.archived && <Button variant="secondary" className="record-section" onClick={() => open({ kind: "plant", id: plant.id, defaults: { stage: "Archived", archived: true } })}><Archive size={16} /> Archive plant</Button>}
    </>;
  }
  const filtered = sortPlants(data.plants.filter(row => row.archived === archived && (!stage || plantStage(row) === stage) && textMatches(query, row.name, row.code, strainName(data, row.strainId), row.tags, plantSpace(data, row.id)?.name)), data.workspace.plantSort);
  const growing = filtered.filter(row => plantStage(row) !== "Germinating");
  const germinating = filtered.filter(row => plantStage(row) === "Germinating");
  const displayed = !archived && !stage ? [...growing, ...germinating] : filtered;
  const sections = !archived && !stage ? [
    ...(growing.length ? [{ index: 0, title: "Growing plants", count: growing.length }] : []),
    ...(germinating.length ? [{ index: growing.length, title: "Germinating", count: germinating.length, description: "Tracked here, outside the growing plant count." }] : []),
  ] : undefined;
  return <><PageTitle title="Plants" subtitle="Track your current plants and keep a permanent record of past grows." actions={<Button onClick={() => open({ kind: "plant" })}><Plus size={18} /> Add plant</Button>} />
    <div className="filter-bar"><SearchBox value={query} onChange={setQuery} placeholder="Search plants" />
      <select aria-label="Cultivation stage" value={stage} onChange={e => setStage(e.target.value)}><option value="">All stages</option>{stages.map(value => <option key={value}>{value}</option>)}</select>
      <PlantSortSelect />
      <div className="segmented"><button className={!archived ? "selected" : ""} onClick={() => { setArchived(false); setStage(""); }}>Active</button><button className={archived ? "selected" : ""} onClick={() => { setArchived(true); setStage(""); }}>Archive</button></div>
    </div>
    {displayed.length ? <PlantCardGrid className="record-card-grid" plants={displayed} sections={sections} archived={archived} canReorder={!query && !stage} /> : <Empty text={query || stage ? "No matching plants." : archived ? "No archived plants." : "No active plants."} action={!archived && !query && !stage ? "Add plant" : undefined} onClick={() => open({ kind: "plant" })} />}
  </>;
}

export function Seeds() {
  const { data, route, open, go } = useWorkspace();
  const [query, setQuery] = useState("");
  const [seedType, setSeedType] = useState("");
  const [generation, setGeneration] = useState("");
  const [layout, setLayout] = useState("grid");
  const batch = data.batches.find(row => row.id === route.id);
  if (batch) {
    const strain = data.strains.find(row => row.id === batch.strainId);
    const name = strain?.name || "Unknown strain";
    const strainPhoto = data.photos.find(photo => photo.strainId === batch.strainId);
    const node = data.nodes.find(row => row.batchId === batch.id);
    const source = strain?.description.match(/(?:^|\n)Source: (https?:\/\/\S+)/)?.[1];
    const description = strain?.description.replace(/\nSource: .*$/s, "").trim();
    const cycle = strain ? strainHarvestCycle(strain, parentStrainsForStrain(data, strain.id)) : null;
    return <><Back view="seeds">Seed vault</Back><PageTitle title={name} subtitle={`${batch.generation || "Seed batch"} · ${batch.id}`} actions={<>
      {editButton(() => open({ kind: "batch", id: batch.id }))}
      <Button onClick={() => open({ kind: "plant", defaults: { batchId: batch.id, strainId: batch.strainId, name, seedType: batch.seedType, lifecycle: batch.lifecycle, breeder: batch.breeder, deduct: batch.quantity > 0 } })}><Sprout size={17} /> Create plant</Button>
    </>} />
      <div className="record-top"><section className="panel record-panel"><SectionTitle actions={<Button size="small" variant="secondary" onClick={() => go("genetics", node?.id)}><Dna size={15} /> Lineage</Button>}>Batch details</SectionTitle>
        {strainPhoto ? <figure className="breeder-feature"><img src={photoUrl(strainPhoto)} alt={`Strain reference for ${name}`} /><figcaption>Strain reference photo · <button className="text-button" onClick={() => go("strains", batch.strainId)}>View strain</button></figcaption></figure> : <BreederReferencePhoto name={name} />}
        <Facts values={[["Available", batch.quantity], ["Originally acquired", batch.original], ["Vault count", batch.includeInCount ? "Included" : "Excluded"], ["Breeder", batch.breeder], ["Lineage", batch.lineage], ["Seed type", batch.seedType], ["Flowering type", batch.lifecycle], ["Acquired / produced", dateLabel(batch.acquired)], ["Storage", batch.storage], ["Source", batch.source], ["Breeding project", batch.projectId && <button className="text-button" onClick={() => go("projects", batch.projectId!)}>{data.projects.find(row => row.id === batch.projectId)?.name}</button>]]} />
        {batch.notes && <p className="record-notes">{batch.notes}</p>}<Tags value={batch.tags} />
      </section><section className="panel record-panel"><SectionTitle actions={<Button size="small" variant="secondary" onClick={() => open({ kind: "inventory", defaults: { batchId: batch.id } })}><Plus size={15} /> Add activity</Button>}>Inventory history</SectionTitle>
        {data.transactions.filter(row => row.batchId === batch.id).map(row => <div className="simple-row" key={row.id}><Wheat size={17} /><span><strong>{row.type}</strong><small>{dateLabel(row.date)}{row.notes ? " · " + row.notes : ""}</small></span><strong className={row.delta > 0 ? "positive" : ""}>{row.delta > 0 ? "+" : ""}{row.delta}</strong></div>)}
        {!data.transactions.some(row => row.batchId === batch.id) && <Empty text="No inventory activity." />}
      </section></div>
      {strain && <section className="panel record-panel record-section"><SectionTitle actions={<Button size="small" variant="secondary" onClick={() => go("strains", strain.id)}><Dna size={15} /> View strain</Button>}>Strain information</SectionTitle>
        <Facts wide={["Description"]} values={[["Breeder", strain.breeder], ["Generation", strain.generation], ["Estimated harvest", cycle && `${cycle.min}–${cycle.max} days from sprout · ${cycle.source}`], ["Description", description || "No strain description recorded yet."], ["Source", source ? <a href={source} target="_blank" rel="noopener noreferrer">View source</a> : ""]]} />
      </section>}
      <Gallery target="batch" ownerId={batch.id} photos={data.photos.filter(row => row.batchId === batch.id)} />
      <section className="record-section"><SectionTitle>Plants from this batch</SectionTitle><div className="panel list-panel">
        {data.plants.filter(row => row.batchId === batch.id).map(row => <button className="simple-row" key={row.id} onClick={() => go("plants", row.id)}><Sprout size={17} /><span><strong>{row.name}</strong><small>{row.code}</small></span><Stage stage={plantStage(row)} /></button>)}
        {!data.plants.some(row => row.batchId === batch.id) && <Empty text="No plants linked to this batch." />}
      </div></section>
    </>;
  }
  const rows = data.batches.filter(row => (!seedType || row.seedType === seedType) && (!generation || row.generation === generation) && textMatches(query, strainName(data, row.strainId), row.breeder, row.lineage, row.tags, row.source, row.storage));
  const count = countedSeeds(data.batches);
  return <><PageTitle title="Seed Vault" subtitle={`${count.seeds} seeds in ${count.batches} counted batches`} actions={<Button onClick={() => open({ kind: "batch" })}><Plus size={18} /> Add seed batch</Button>} />
    <div className="filter-bar"><SearchBox value={query} onChange={setQuery} placeholder="Search seed batches" />
      <select aria-label="Seed type" value={seedType} onChange={e => setSeedType(e.target.value)}><option value="">All seed types</option><option>Feminized</option><option>Regular</option></select>
      <select aria-label="Generation" value={generation} onChange={e => setGeneration(e.target.value)}><option value="">All generations</option>{[...new Set(data.batches.map(row => row.generation).filter(Boolean))].sort().map(value => <option key={value}>{value}</option>)}</select>
      <div className="segmented icon-segmented"><button aria-label="Grid view" className={layout === "grid" ? "selected" : ""} onClick={() => setLayout("grid")}><LayoutGrid size={17} /></button><button aria-label="Table view" className={layout === "table" ? "selected" : ""} onClick={() => setLayout("table")}><List size={18} /></button></div>
    </div>
    {!rows.length ? <Empty text="No matching seed batches." /> : layout === "grid" ? <div className="record-card-grid">
      {rows.map(row => {
        const photo = data.photos.find(item => item.batchId === row.id);
        const strainPhoto = !photo && data.photos.find(item => item.strainId === row.strainId);
        const name = strainName(data, row.strainId);
        const breederImage = !photo && !strainPhoto && breederImageFor(name);
        return <button className="panel collection-card" key={row.id} onClick={() => go("seeds", row.id)}>
          {photo?.caption.startsWith("Breeder reference photo") ? <span className="collection-breeder-image"><img loading="lazy" src={photoUrl(photo)} alt={photo.caption} /><small>Breeder site photo</small></span> : photo ? <img className="collection-image" src={photoUrl(photo)} alt={photo.caption || `${name} seed batch photograph`} /> : strainPhoto ? <span className="collection-breeder-image"><img loading="lazy" src={photoUrl(strainPhoto)} alt="" /><small>Strain reference</small></span> : breederImage ? <span className="collection-breeder-image"><img loading="lazy" src={breederImage.path} alt="" /><small>Breeder site photo</small></span> : <span className="metric-icon metric-gold"><Wheat size={20} /></span>}
          <span className="collection-up"><ArrowUpRight size={16} /></span><h3>{name}</h3><p>{row.breeder || row.source || "Seed batch"}</p>
          <div className="collection-footer"><span>{row.includeInCount ? row.generation || row.seedType : "Excluded from count"}</span><strong>{row.quantity} available</strong></div>
        </button>;
      })}
    </div> : <div className="panel table-scroll"><table><thead><tr><th>Strain</th><th>Breeder</th><th>Generation</th><th>Seed type</th><th>Available</th><th>Counted</th><th>Acquired</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}>
      <td><button className="text-button" onClick={() => go("seeds", row.id)}>{strainName(data, row.strainId)}</button></td><td>{row.breeder || "—"}</td><td>{row.generation || "—"}</td><td>{row.seedType}</td><td>{row.quantity}</td><td>{row.includeInCount ? "Yes" : "No"}</td><td>{dateLabel(row.acquired)}</td>
    </tr>)}</tbody></table></div>}
  </>;
}

export function Journal() {
  const { data, route, open, go } = useWorkspace();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const entry = data.journal.find(row => row.id === route.id);
  if (entry) return <><Back view="journal">Journal</Back><PageTitle title={entry.title} subtitle={`${entry.category} · ${dateLabel(entry.date, { month: "long", day: "numeric", year: "numeric" })}${entry.date.includes("T") ? " · " + entry.date.split("T")[1] : ""}`} actions={editButton(() => open({ kind: "journal", id: entry.id }))} />
    <div className="panel record-panel"><Facts values={[
      ["Growing space", entry.spaceId && <button className="text-button" onClick={() => go("spaces", entry.spaceId!)}>{data.spaces.find(row => row.id === entry.spaceId)?.name}</button>],
      ["Temperature", entry.temperature !== null && `${entry.temperature} °C` || ""], ["Humidity", entry.humidity !== null && `${entry.humidity}%` || ""],
      ["pH", entry.ph], ["Water volume", entry.volume !== null && `${entry.volume} L` || ""], ["Other measurements", entry.measurements],
    ]} />{entry.notes && <p className="record-notes">{entry.notes}</p>}<Tags value={entry.tags} />
    <div className="record-links">{data.journalPlants.filter(row => row.journalId === entry.id).map(row => <Button variant="secondary" size="small" key={row.plantId} onClick={() => go("plants", row.plantId)}><Sprout size={15} />{data.plants.find(plant => plant.id === row.plantId)?.name}</Button>)}</div></div>
    <Gallery target="journal" ownerId={entry.id} photos={data.photos.filter(row => row.journalId === entry.id)} />
  </>;
  const rows = data.journal.filter(row => (!category || row.category === category) && textMatches(query, row.title, row.notes, row.tags, data.spaces.find(space => space.id === row.spaceId)?.name));
  return <><PageTitle title="Cultivation Journal" subtitle="Keep a shared timeline of observations, measurements and care." actions={<Button onClick={() => open({ kind: "journal" })}><Plus size={18} /> Log entry</Button>} />
    <div className="quick-actions">{["Watering", "Feeding", "General observations", "Photographs"].map(value => <Button key={value} size="small" variant="secondary" onClick={() => open({ kind: "journal", defaults: { category: value } })}><Plus size={15} />{value === "Watering" ? "Mark watered" : value}</Button>)}</div>
    <div className="filter-bar"><SearchBox value={query} onChange={setQuery} placeholder="Search journal" /><select aria-label="Journal category" value={category} onChange={e => setCategory(e.target.value)}><option value="">All categories</option>{categories.map(value => <option key={value}>{value}</option>)}</select></div>
    <div className="panel"><JournalRows entries={rows} /></div>
  </>;
}

export function Spaces() {
  const { data, route, open, go } = useWorkspace();
  const space = data.spaces.find(row => row.id === route.id);
  if (space) {
    const assignments = data.assignments.filter(row => row.spaceId === space.id);
    return <><Back view="spaces">Growing spaces</Back><PageTitle title={space.name} subtitle={space.description} actions={editButton(() => open({ kind: "space", id: space.id }))} />
      <div className="record-top"><section className="panel record-panel"><SectionTitle>Space details</SectionTitle><Facts values={[["Dimensions", space.dimensions], ["Equipment", space.equipment], ["Environment", space.environment]]} /></section>
      <section className="panel record-panel"><SectionTitle>Plant assignments</SectionTitle>{assignments.length ? assignments.map(row => <button key={row.id} className="simple-row" onClick={() => go("plants", row.plantId)}><Sprout size={17} /><span><strong>{data.plants.find(plant => plant.id === row.plantId)?.name}</strong><small>{dateLabel(row.from)} – {row.to ? dateLabel(row.to) : "Present"}</small></span></button>) : <Empty text="No plant assignments." />}</section></div>
      <section className="record-section"><SectionTitle actions={<Button size="small" variant="secondary" onClick={() => open({ kind: "journal", defaults: { spaceId: space.id } })}><Plus size={15} /> Log entry</Button>}>Space journal</SectionTitle><div className="panel"><JournalRows entries={data.journal.filter(row => row.spaceId === space.id)} /></div></section>
    </>;
  }
  return <><PageTitle title="Growing Spaces" subtitle="Manage equipment, plant assignments and environmental notes by location." actions={<Button onClick={() => open({ kind: "space" })}><Plus size={18} /> Add space</Button>} />
    {data.spaces.length ? <div className="record-card-grid">{data.spaces.map(row => <button className="panel collection-card" key={row.id} onClick={() => go("spaces", row.id)}>
      <span className="metric-icon metric-green"><MapPin size={19} /></span><span className="collection-up"><ArrowUpRight size={16} /></span><h3>{row.name}</h3><p>{row.description || row.dimensions || "Growing space"}</p>
      <div className="collection-footer">{data.assignments.filter(assignment => assignment.spaceId === row.id && !assignment.to).length} assigned plants</div>
    </button>)}</div> : <Empty text="No growing spaces recorded." />}
  </>;
}

export function Projects() {
  const { data, route, open, go } = useWorkspace();
  const project = data.projects.find(row => row.id === route.id);
  const [selected, setSelected] = useState("");
  if (project) {
    const batches = data.batches.filter(row => row.projectId === project.id);
    const parent = (id: string | null, projectId: string | null, name: string) => {
      if (id) return <button className="text-button" onClick={() => go("plants", id)}>{data.plants.find(row => row.id === id)?.name || "Unknown"}</button>;
      if (projectId) { const linked = data.projects.find(row => row.id === projectId); return linked ? <button className="text-button" onClick={() => go("projects", linked.id)}>{linked.name}</button> : "Unknown"; }
      const matching = data.projects.filter(item => item.name.trim().replace(/\s+/g, " ").toLocaleLowerCase() === name.trim().replace(/\s+/g, " ").toLocaleLowerCase());
      return matching.length === 1 && matching[0].id !== project.id ? <button className="text-button" onClick={() => go("projects", matching[0].id)}>{name}</button> : name || "Unknown";
    };
    const dates = [
      { id: "start", date: project.started, title: "Project started" }, { id: "cross", date: project.crossed, title: "Cross recorded" },
      { id: "complete", date: project.completed, title: "Project completed" }, ...data.milestones.filter(row => row.projectId === project.id),
      ...batches.map(batch => ({ id: "batch-" + batch.id, date: batch.acquired, title: strainName(data, batch.strainId) + " batch recorded" })),
    ].filter(item => item.date).sort((a, b) => a.date.localeCompare(b.date));
    const uniqueRoot = "project:" + project.id;
    const batchesNodes = batches.flatMap(batch => data.nodes.filter(node => node.batchId === batch.id));
    return <><Back view="projects">Breeding projects</Back><PageTitle title={project.name} subtitle={`${project.status}${project.generation ? " · " + project.generation : ""}`} actions={editButton(() => open({ kind: "project", id: project.id }))} />
      <div className="record-top"><section className="panel record-panel"><SectionTitle>Project details</SectionTitle>
        <Facts values={[["Associated strain", project.strainId && <button className="text-button" onClick={() => go("strains", project.strainId!)}>{strainName(data, project.strainId)}</button>], ["Maternal plant", parent(project.motherId, project.motherProjectId, project.motherName)], ["Paternal plant", parent(project.fatherId, project.fatherProjectId, project.fatherName)], ["Generation", project.generation], ["Status", project.status]]} />
        {project.description && <p className="record-notes">{project.description}</p>}{project.notes && <p className="record-notes">{project.notes}</p>}
        <div className="record-links">{data.projectNodes.filter(row => row.projectId === project.id).map(link => {
          const node = nodeRecord(data, link.nodeId);
          return node && <Button key={link.nodeId} variant="secondary" size="small" onClick={() => go("genetics", link.nodeId)}><Dna size={15} />{node.label}</Button>;
        })}{data.projectLinks.filter(row => row.fromId === project.id || row.toId === project.id).map(link => {
          const related = data.projects.find(row => row.id === (link.fromId === project.id ? link.toId : link.fromId));
          return related && <Button key={link.fromId + link.toId} variant="secondary" size="small" onClick={() => go("projects", related.id)}>{related.name}</Button>;
        })}</div>
      </section><section className="panel record-panel"><SectionTitle actions={<Button size="small" variant="secondary" onClick={() => open({ kind: "milestone", defaults: { projectId: project.id } })}><Plus size={15} /> Add milestone</Button>}>Project timeline</SectionTitle>
      {dates.length ? dates.map(item => <div className="simple-row" key={item.id}><span><strong>{item.title}</strong><small>{dateLabel(item.date)}{"notes" in item && item.notes ? " · " + item.notes : ""}</small></span></div>) : <Empty text="No milestones recorded." />}</section></div>
      <section className="record-section"><SectionTitle actions={<div className="section-actions"><Button size="small" variant="secondary" onClick={() => open({ kind: "projectParents", id: project.id })}><Pencil size={15} /> Edit parents</Button><Button size="small" variant="secondary" onClick={() => open({ kind: "projectDescendants", id: project.id })}><Pencil size={15} /> Edit descendants</Button><select aria-label="Project family tree root" value={selected} onChange={event => setSelected(event.target.value)}><option value="">Project parents</option>{batchesNodes.map(node => <option key={node.id} value={node.id}>{nodeRecord(data, node.id)?.label}</option>)}</select></div>}>Family tree</SectionTitle>
        <Pedigree root={batchesNodes.some(node => node.id === selected) ? selected : uniqueRoot} project={project} onEditParents={() => open({ kind: "projectParents", id: project.id })} />
      </section>
      <section className="record-section"><SectionTitle actions={<Button size="small" variant="secondary" onClick={() => open({ kind: "batch", defaults: { projectId: project.id, generation: project.generation } })}><Plus size={15} /> Add resulting batch</Button>}>Resulting seed batches</SectionTitle>
        <div className="panel list-panel">{batches.length ? batches.map(row => <button className="simple-row" key={row.id} onClick={() => go("seeds", row.id)}><Wheat size={17} /><span><strong>{strainName(data, row.strainId)}</strong><small>{row.generation} · {row.quantity} available</small></span><ArrowUpRight size={15} /></button>) : <Empty text="No resulting batches yet." />}</div>
      </section><Gallery target="project" ownerId={project.id} photos={projectPhotos(data, project.id)} sourceLabel={photo => photo.projectId ? "Project photo" : photo.strainId ? `${strainName(data, photo.strainId)} strain photo` : "Resulting batch photo"} />
    </>;
  }
  return <><PageTitle title="Breeding Projects" subtitle="Document parent plants, project milestones and resulting seed batches." actions={<Button onClick={() => open({ kind: "project" })}><Plus size={18} /> Add project</Button>} />
    {data.projects.length ? <div className="record-card-grid">{data.projects.map(row => <button className="panel collection-card" key={row.id} onClick={() => go("projects", row.id)}>
      <span className="metric-icon metric-purple"><Dna size={20} /></span><span className="collection-up"><ArrowUpRight size={16} /></span><h3>{row.name}</h3><p>{row.description || "Breeding project"}</p><div className="collection-footer"><span>{row.generation || "—"}</span><strong>{row.status}</strong></div>
    </button>)}</div> : <Empty text="No breeding projects recorded." />}
  </>;
}
