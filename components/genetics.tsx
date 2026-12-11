"use client";
import { ArrowLeft, Camera, ChevronDown, ChevronUp, Dna, Download, Pencil, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import ReactFlow, { Background, Controls, Handle, Position, type Edge, type Node, type NodeProps, type ReactFlowInstance } from "reactflow";
import type { WorkspaceData } from "@/lib/workspace";
import { parentStrainsForStrain, strainHarvestCycle } from "@/lib/domain";
import { BreederReferencePhoto, Empty, Facts, PageTitle, SectionTitle } from "./common";
import { nodeRecord, photoUrl, useWorkspace } from "./state";
import { Button } from "./ui/button";

type Project = WorkspaceData["projects"][number];
type PedigreeRecord = NonNullable<ReturnType<typeof nodeRecord>>;
type TreeNode = { label: string; subtitle: string; kind: string; record?: PedigreeRecord; projectId?: string; root?: boolean; expanded?: boolean; toggle?: () => void; editParents?: () => void };
const WIDTH = 176;
const HEIGHT = 75;
const recordGroups = ["Growing now", "Seeds on hand", "Previously tracked", "Plants and seed batches", "Reference strains"];

function searchText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function rankedRecords(data: WorkspaceData) {
  const growing = new Set(data.plants.filter(plant => !plant.archived).map(plant => plant.strainId));
  const stocked = new Set(data.batches.filter(batch => batch.quantity > 0).map(batch => batch.strainId));
  const tracked = new Set([...data.plants.map(plant => plant.strainId), ...data.batches.map(batch => batch.strainId), ...data.photos.flatMap(photo => photo.strainId ? [photo.strainId] : [])]);
  const inProjects = new Set(data.projectNodes.map(link => link.nodeId));
  return data.nodes.flatMap(node => {
    const record = nodeRecord(data, node.id);
    if (!record) return [];
    const rank = node.strainId ? growing.has(node.strainId) ? 0 : stocked.has(node.strainId) ? 1 : tracked.has(node.strainId) || inProjects.has(node.id) ? 2 : 4 : 3;
    const strain = node.strainId ? data.strains.find(row => row.id === node.strainId) : null;
    return [{ node, record, rank, search: searchText(`${record.label} ${record.sub} ${record.kind} ${strain?.breeder || ""}`) }];
  }).sort((a, b) => a.rank - b.rank || a.record.label.localeCompare(b.record.label, undefined, { sensitivity: "base" }));
}

function PedigreeNode({ data }: NodeProps<TreeNode>) {
  const { go } = useWorkspace();
  return <div className={`pedigree-node ${data.root ? "pedigree-root" : ""} ${data.kind === "Unknown" ? "pedigree-unknown" : ""}`}>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <button disabled={!data.record && !data.projectId && !data.editParents} className="node-record nodrag" onClick={() => data.editParents ? data.editParents() : data.projectId ? go("projects", data.projectId) : data.record && go(data.record.view, data.record.id)}><small>{data.kind}</small><strong>{data.label}</strong><span>{data.subtitle}</span></button>
    {data.toggle && <button className="pedigree-expand nodrag" onClick={data.toggle} aria-label={data.expanded ? "Collapse branch" : "Expand branch"}>{data.expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</button>}
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </div>;
}

const nodeTypes = { pedigree: PedigreeNode };

function downloadTree(nodes: Node<TreeNode>[], edges: Edge[]) {
  if (!nodes.length) return;
  const maxX = Math.max(...nodes.map(node => node.position.x)) + WIDTH + 36;
  const maxY = Math.max(...nodes.map(node => node.position.y)) + HEIGHT + 36;
  const ratio = Math.min(2, 6000 / Math.max(maxX, maxY));
  const canvas = document.createElement("canvas");
  canvas.width = maxX * ratio;
  canvas.height = maxY * ratio;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(ratio, ratio);
  ctx.fillStyle = "#111613";
  ctx.fillRect(0, 0, maxX, maxY);
  const index = new Map(nodes.map(node => [node.id, node]));
  for (const edge of edges) {
    const source = index.get(edge.source)!, target = index.get(edge.target)!;
    const x = source.position.x + WIDTH, y = source.position.y + HEIGHT / 2;
    const x2 = target.position.x, y2 = target.position.y + HEIGHT / 2;
    ctx.strokeStyle = "#7b9c81";
    ctx.lineWidth = 1.5;
    ctx.setLineDash(edge.label === "Origin" ? [5, 5] : []);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo((x + x2) / 2, y, (x + x2) / 2, y2, x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#b4c4b4";
    ctx.font = "11px sans-serif";
    ctx.fillText(String(edge.label || ""), (x + x2) / 2 - 18, (y + y2) / 2 - 5);
  }
  for (const node of nodes) {
    const { x, y } = node.position;
    ctx.fillStyle = node.data.root ? "#283d2c" : "#202922";
    ctx.fillRect(x, y, WIDTH, HEIGHT);
    ctx.fillStyle = "#9db29f";
    ctx.font = "11px sans-serif";
    ctx.fillText(node.data.kind, x + 11, y + 18, WIDTH - 22);
    ctx.fillStyle = "#f3f4ed";
    ctx.font = "bold 15px sans-serif";
    ctx.fillText(node.data.label, x + 11, y + 39, WIDTH - 22);
    ctx.font = "11px sans-serif";
    ctx.fillStyle = "#adb8ac";
    ctx.fillText(node.data.subtitle, x + 11, y + 58, WIDTH - 22);
  }
  canvas.toBlob(blob => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "growsuite-lineage.png";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "image/png");
}

export function Pedigree({ root, project, onEditParents }: { root: string; project?: Project; onEditParents?: () => void }) {
  const { data } = useWorkspace();
  const [direction, setDirection] = useState("Ancestors");
  const [branch, setBranch] = useState<Record<string, boolean>>({});
  const [instance, setInstance] = useState<ReactFlowInstance | null>(null);
  const { nodes, edges } = useMemo(() => {
    const towardParents = direction === "Ancestors";
    const links = data.ancestry.map(edge => ({ ...edge }));
    const projectId = project ? "project:" + project.id : "";
    const normalizeName = (name: string) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase();
    const projectsByName = new Map<string, Project[]>();
    for (const item of data.projects) {
      const key = normalizeName(item.name);
      projectsByName.set(key, [...(projectsByName.get(key) || []), item]);
    }
    if (project) for (const item of data.projects) {
      const childId = "project:" + item.id;
      const batches = data.batches.filter(batch => batch.projectId === item.id);
      for (const [role, plantId, parentProjectId, name] of ([["Maternal", item.motherId, item.motherProjectId, item.motherName], ["Paternal", item.fatherId, item.fatherProjectId, item.fatherName]] as const)) {
        const plantNode = data.nodes.find(node => plantId !== null && node.plantId === plantId);
        const matches = name ? projectsByName.get(normalizeName(name)) || [] : [];
        const matchedProject = matches.length === 1 && matches[0].id !== item.id ? matches[0] : null;
        const parentId = plantNode?.id || (parentProjectId ? "project:" + parentProjectId : name ? matchedProject ? "project:" + matchedProject.id : `historical:${role}:${item.id}` : "");
        if (!parentId) continue;
        links.push({ childId, parentId, role, demo: false });
        if (!plantNode) for (const batch of batches) {
          const batchNode = data.nodes.find(node => node.batchId === batch.id);
          if (batchNode) links.push({ childId: batchNode.id, parentId, role, demo: false });
        }
      }
      if (!towardParents) for (const batch of batches) {
        const batchNode = data.nodes.find(node => node.batchId === batch.id);
        if (batchNode) links.push({ childId: batchNode.id, parentId: childId, role: "Result", demo: false });
      }
    }
    const found = new Map<string, { depth: number; record?: PedigreeRecord; projectId?: string; kind: string; label: string; subtitle: string }>();
    const selectedEdges = new Map<string, { childId: string; parentId: string; role: string }>();
    const expandable = new Set<string>();
    const defaultDepth = 2;
    function walk(id: string, depth: number, path: Set<string>) {
      if (path.has(id)) return;
      const existing = found.get(id);
      if (existing && existing.depth >= depth) return;
      const record = nodeRecord(data, id) || undefined;
      const unknown = id.startsWith("unknown:");
      const historical = id.startsWith("historical:");
      const linkedProject = id.startsWith("project:") ? data.projects.find(item => "project:" + item.id === id) : undefined;
      const historicalProject = historical ? data.projects.find(item => id.endsWith(":" + item.id)) : undefined;
      const [, side] = id.split(":");
      found.set(id, { depth, record, projectId: linkedProject?.id, kind: record?.kind || (unknown ? "Unknown" : historical ? "Historical plant" : "Breeding project"),
        label: record?.label || (unknown ? `Unknown ${side.toLowerCase()}` : historical ? (side === "Maternal" ? historicalProject?.motherName : historicalProject?.fatherName) || "Unknown" : linkedProject?.name || "Unknown"), subtitle: record?.sub || linkedProject?.generation || "" });
      if (unknown || historical) return;
      const connections = links.filter(edge => (towardParents ? edge.childId : edge.parentId) === id);
      if (towardParents && (depth === 0 || connections.some(edge => edge.role !== "Origin"))) {
        for (const role of ["Maternal", "Paternal"]) {
          if (!connections.some(edge => edge.role === role)) connections.push({ childId: id, parentId: `unknown:${role}:${id}`, role, demo: false });
        }
      }
      if (connections.length && depth > 0) expandable.add(id);
      if (branch[id] === false || (depth >= defaultDepth && !branch[id])) return;
      for (const edge of connections) {
        const key = edge.childId + ":" + edge.role + ":" + edge.parentId;
        selectedEdges.set(key, edge);
        walk(towardParents ? edge.parentId : edge.childId, depth + 1, new Set([...path, id]));
      }
    }
    walk(root, 0, new Set());
    const maxDepth = Math.max(...Array.from(found.values(), item => item.depth));
    const groups = new Map<number, string[]>();
    for (const [id, item] of found) groups.set(item.depth, [...(groups.get(item.depth) || []), id]);
    const rows = Math.max(...Array.from(groups.values(), group => group.length));
    const nodes: Node<TreeNode>[] = Array.from(found, ([id, item]) => {
      const group = groups.get(item.depth)!;
      const index = group.indexOf(id);
      const expanded = branch[id] ?? item.depth < defaultDepth;
      const toggle = expandable.has(id) ? () => setBranch(value => ({ ...value, [id]: !expanded })) : undefined;
      return { id, type: "pedigree", position: { x: 36 + (towardParents ? maxDepth - item.depth : item.depth) * 242, y: 36 + ((rows - group.length) / 2 + index) * 108 },
        data: { record: item.record, projectId: item.projectId, label: item.label, kind: item.kind, subtitle: item.subtitle, root: id === root, expanded, toggle,
          editParents: project && id.startsWith("unknown:") && id.endsWith(":" + projectId) ? onEditParents : undefined }, draggable: false, connectable: false };
    });
    const edges: Edge[] = Array.from(selectedEdges, ([id, edge]) => ({
      id, source: edge.parentId, target: edge.childId, label: edge.role, type: "default",
      style: { stroke: edge.role === "Paternal" ? "#9284ab" : "#729579", strokeWidth: 1.5, strokeDasharray: edge.role === "Origin" ? "4 4" : undefined },
      labelStyle: { fill: "#9caaa0", fontSize: 10 }, labelBgStyle: { fill: "#171d19" }, labelBgPadding: [4, 3],
    }));
    return { nodes, edges };
  }, [data, root, project, onEditParents, branch, direction]);

  useEffect(() => {
    if (!instance) return;
    const id = window.setTimeout(() => { void instance.fitView({ padding: 0.22, duration: 170, maxZoom: 1.16 }); }, 60);
    return () => window.clearTimeout(id);
  }, [instance, root, direction, nodes.length]);

  return <div className="panel pedigree">
    <div className="pedigree-toolbar"><div className="segmented">{["Ancestors", "Descendants"].map(value => <button key={value} className={direction === value ? "selected" : ""} onClick={() => { setDirection(value); setBranch({}); }}>{value}</button>)}</div>
      <Button size="small" variant="secondary" onClick={() => downloadTree(nodes, edges)}><Download size={15} /> Export PNG</Button>
    </div>
    <div className="pedigree-flow"><ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onInit={setInstance} minZoom={0.12} maxZoom={2} panOnScroll zoomOnPinch zoomOnDoubleClick={false} proOptions={{ hideAttribution: true }} nodesFocusable={false} edgesFocusable={false}>
      <Background gap={21} color="#39473e" /><Controls showInteractive={false} />
    </ReactFlow></div>
  </div>;
}

export function Genetics({ strainsOnly = false }: { strainsOnly?: boolean }) {
  const { data, route, go, open, showPhotos } = useWorkspace();
  const [recordQuery, setRecordQuery] = useState("");
  const records = useMemo(() => rankedRecords(data), [data]);
  const query = searchText(recordQuery);
  const compactQuery = query.replace(/ /g, "");
  const matchingRecords = query ? records.filter(row => query.split(" ").every(part => row.search.includes(part)) || row.search.replace(/ /g, "").includes(compactQuery)).sort((a, b) => {
    const matchRank = (name: string) => {
      const compact = searchText(name).replace(/ /g, "");
      return compact === compactQuery ? 0 : compact.startsWith(compactQuery) ? 1 : compact.includes(compactQuery) ? 2 : 3;
    };
    return matchRank(a.record.label) - matchRank(b.record.label) || a.rank - b.rank || a.record.label.localeCompare(b.record.label);
  }) : records;
  const root = data.nodes.find(node => (strainsOnly ? node.strainId === route.id : node.id === route.id)) || records[0]?.node;
  const record = root && nodeRecord(data, root.id);
  const strainId = strainsOnly ? route.id : route.id && root?.strainId;
  const strain = data.strains.find(row => row.id === strainId);
  const strainPhotos = strain ? data.photos.filter(photo => photo.strainId === strain.id) : [];
  const source = strain?.description.match(/(?:^|\n)Source: (https?:\/\/\S+)/)?.[1];
  const strainDescription = strain?.description.replace(/\nSource: .*$/s, "") || "";
  const parents = data.ancestry.filter(edge => edge.childId === root?.id);
  const blocked = root?.batchId && data.batches.find(batch => batch.id === root.batchId)?.projectId;
  return <>
    {strain && <button className="text-button back-button" onClick={() => go("genetics")}><ArrowLeft size={15} /> Genetics</button>}
    <PageTitle title={strain ? strain.name : "Genetics"} subtitle={strain ? "Strain record and genetic lineage" : "Explore maternal and paternal relationships across your collection."}
      actions={<>{strain && <Button variant="secondary" onClick={() => open({ kind: "strain", id: strain.id })}><Pencil size={16} /> Edit strain</Button>}
      <Button onClick={() => open({ kind: "strain" })}><Plus size={18} /> Add strain</Button></>} />
    {strain && <section className="panel record-panel record-section"><SectionTitle actions={<Button size="small" variant="secondary" onClick={() => open({ kind: "upload", defaults: { target: "strain", ownerId: strain.id } })}><Camera size={15} /> Upload photo</Button>}>Strain details</SectionTitle>
      {!strainPhotos.length && <BreederReferencePhoto name={strain.name} />}
      {strainPhotos.length > 0 && <div className="gallery-grid strain-photo-grid">{strainPhotos.map((photo, index) => <button className="gallery-photo panel" key={photo.id} onClick={() => showPhotos(strainPhotos, index)}><img src={photoUrl(photo)} alt={photo.caption || `${strain.name} strain photograph`} /><span>{photo.caption || "Strain photo"}</span></button>)}</div>}
      <Facts wide={["Description"]} values={[["Breeder", strain.breeder], ["Generation", strain.generation], ["Estimated harvest", (() => { const cycle = strainHarvestCycle(strain, parentStrainsForStrain(data, strain.id)); return `${cycle.min}–${cycle.max} days from sprout · ${cycle.source}`; })()], ["Description", <span key="description" style={{ whiteSpace: "pre-line" }}>{strainDescription}</span>], ["Source", source ? <a key="source" href={source} target="_blank" rel="noopener noreferrer">View source</a> : ""]]} />
    </section>}
    {!root || !record ? <Empty text="Add a strain to start documenting lineage." action="Add strain" onClick={() => open({ kind: "strain" })} /> : <>
      <div className="filter-bar genetic-filter"><label className="filter-search"><Search size={17} /><input type="search" aria-label="Search genetic records" placeholder="Search strains and records" value={recordQuery} onChange={event => setRecordQuery(event.target.value)} /></label>
      <select className="genetic-record-select" aria-label="Genetic record" value={query ? "" : root.id} disabled={!matchingRecords.length} onChange={event => { setRecordQuery(""); go("genetics", event.target.value); }}>
        {query && <option value="" disabled>{matchingRecords.length ? `${matchingRecords.length} matching records` : "No matching records"}</option>}
        {recordGroups.map((group, rank) => {
          const options = matchingRecords.filter(row => row.rank === rank);
          return options.length ? <optgroup key={group} label={group}>{options.map(({ node, record }) => <option key={node.id} value={node.id}>{record.label} · {record.kind}{record.sub ? " · " + record.sub : ""}</option>)}</optgroup> : null;
        })}
      </select>
      <Button variant="secondary" onClick={() => blocked ? go("projects", blocked) : open({ kind: "ancestry", defaults: { childId: root.id, motherId: parents.find(edge => edge.role === "Maternal")?.parentId, fatherId: parents.find(edge => edge.role === "Paternal")?.parentId } })}><Pencil size={15} /> {blocked ? "Edit breeding project" : "Edit ancestry"}</Button>
      </div>
      <Pedigree key={root.id} root={root.id} />
    </>}
  </>;
}
