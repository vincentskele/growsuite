"use client";
import { createContext, useContext } from "react";
import type { WorkspaceData } from "@/lib/workspace";
import { plantStage } from "@/lib/domain";

export type View = "overview" | "plants" | "seeds" | "genetics" | "projects" | "journal" | "spaces" | "calendar" | "analytics" | "settings" | "strains";
export type WorkspaceForm = { kind: string; id?: string; defaults?: Record<string, unknown> };
export type Route = { view: View; id?: string };
export type Photo = WorkspaceData["photos"][number];
export type Plant = WorkspaceData["plants"][number];

export function sortPlants(plants: Plant[], sort: string) {
  const stageRank = ["Flowering", "Vegetative", "Seedling", "Germinating", "Harvested", "Archived"];
  const start = (plant: Plant) => plant.sprout || plant.germination;
  const fallback = (a: Plant, b: Plant) => a.code.localeCompare(b.code);
  return [...plants].sort((a, b) => {
    if (sort === "youngest" || sort === "oldest") {
      const aDate = start(a), bDate = start(b);
      if (!aDate) return bDate ? 1 : fallback(a, b);
      if (!bDate) return -1;
      return (sort === "youngest" ? bDate.localeCompare(aDate) : aDate.localeCompare(bDate)) || fallback(a, b);
    }
    if (sort === "custom") return (a.manualOrder ?? Number.MAX_SAFE_INTEGER) - (b.manualOrder ?? Number.MAX_SAFE_INTEGER) || fallback(a, b);
    return stageRank.indexOf(plantStage(a)) - stageRank.indexOf(plantStage(b)) || (a.germination || "9999").localeCompare(b.germination || "9999") || fallback(a, b);
  });
}

export const WorkspaceContext = createContext<{
  data: WorkspaceData;
  today: string;
  route: Route;
  go: (view: View, id?: string) => void;
  open: (form: WorkspaceForm) => void;
  showPhotos: (photos: Photo[], start?: number, compare?: boolean, ageFrom?: string) => void;
  mutate: (action: string, values: Record<string, unknown> | FormData) => Promise<string | null>;
} | null>(null);

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("Missing workspace");
  return ctx;
}

export function photoUrl(photo: Photo, original = false) {
  return photo.demoPath || `/api/media/${photo.id}${original ? "?original" : ""}`;
}

export function plantSpace(data: WorkspaceData, id: string) {
  const assignment = data.assignments.find(row => row.plantId === id && !row.to);
  return data.spaces.find(row => row.id === assignment?.spaceId);
}

export function strainName(data: WorkspaceData, id?: string | null) {
  return data.strains.find(strain => strain.id === id)?.name || "Unknown strain";
}

export function projectPhotos(data: WorkspaceData, projectId: string) {
  const project = data.projects.find(row => row.id === projectId);
  const batchIds = new Set(data.batches.filter(row => row.projectId === projectId).map(row => row.id));
  return data.photos.filter(photo => photo.projectId === projectId ||
    (project?.strainId && photo.strainId === project.strainId) ||
    (photo.batchId && batchIds.has(photo.batchId)));
}

export function nodeRecord(data: WorkspaceData, id?: string) {
  const node = data.nodes.find(row => row.id === id);
  if (node?.plantId) {
    const plant = data.plants.find(row => row.id === node.plantId);
    return plant ? { id: plant.id, label: plant.name, sub: plant.code, view: "plants" as const, kind: "Plant" } : null;
  }
  if (node?.batchId) {
    const batch = data.batches.find(row => row.id === node.batchId);
    return batch ? { id: batch.id, label: strainName(data, batch.strainId), sub: batch.generation || batch.acquired, view: "seeds" as const, kind: "Seed batch" } : null;
  }
  const strain = data.strains.find(row => row.id === node?.strainId);
  return strain ? { id: strain.id, label: strain.name, sub: strain.generation || strain.breeder, view: "strains" as const, kind: "Strain" } : null;
}
