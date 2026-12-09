"use client";
import { BarChart3, Bell, BookOpen, CalendarDays, Check, ChevronLeft, ChevronRight, Dna, Droplets, FlaskConical, House, Leaf, LockKeyhole, MapPin, Menu, Plus, Search, Settings2, Sprout, Wheat, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { dateKey, dateLabel, dateTimeKey, daysBetween, reminderDateLabel, shiftDate } from "@/lib/domain";
import type { WorkspaceData } from "@/lib/workspace";
import { Dialog, RecordForm } from "./forms";
import { Calendar, Settings } from "./history";
import { Overview } from "./overview";
import { Journal, Plants, Projects, Seeds, Spaces } from "./records";
import { photoUrl, strainName, WorkspaceContext, type Photo, type Route, type View, type WorkspaceForm } from "./state";
import { Button } from "./ui/button";

const Analytics = dynamic(() => import("./analytics").then(module => module.Analytics));
const Genetics = dynamic(() => import("./genetics").then(module => module.Genetics));

const nav = [
  { heading: "WORKSPACE", links: [
    ["overview", "Overview", House], ["plants", "Plants", Sprout], ["seeds", "Seed Vault", Wheat], ["genetics", "Genetics", Dna], ["projects", "Breeding Projects", FlaskConical],
  ] },
  { heading: "TRACKING", links: [
    ["journal", "Journal", BookOpen], ["spaces", "Growing Spaces", MapPin], ["calendar", "Calendar", CalendarDays], ["analytics", "Analytics", BarChart3],
  ] },
  { heading: "PREFERENCES", links: [["settings", "Settings", Settings2]] },
] as const;
const pages = { overview: Overview, plants: Plants, seeds: Seeds, genetics: Genetics, projects: Projects, journal: Journal, spaces: Spaces, calendar: Calendar, analytics: Analytics, settings: Settings, strains: Genetics };
const titles = Object.fromEntries([...nav.flatMap(group => group.links.map(([view, label]) => [view, label])), ["strains", "Genetics"]]);

function currentRoute(): Route {
  const query = new URLSearchParams(window.location.search);
  const view = query.get("view");
  return { view: view && Object.hasOwn(pages, view) ? view as View : "overview", id: query.get("id") || undefined };
}

function urlFor(view: View, id?: string) {
  const query = new URLSearchParams();
  if (view !== "overview") query.set("view", view);
  if (id) query.set("id", id);
  const base = process.env.NEXT_PUBLIC_GROWSUITE_BASE_PATH || "/";
  return query.size ? `${base}?` + query.toString() : base;
}

function PhotosDialog({ data, photos, start, compare, ageFrom, onEdit, close }: { data: WorkspaceData; photos: Photo[]; start: number; compare: boolean; ageFrom?: string; onEdit: (id: string) => void; close: () => void }) {
  const fullscreenTarget = useRef<HTMLDivElement>(null);
  const [canFullscreen, setCanFullscreen] = useState(false);
  useEffect(() => { setCanFullscreen(document.fullscreenEnabled); }, []);
  const [left, setLeft] = useState(start);
  const [right, setRight] = useState(photos.length > 1 ? (start + 1) % photos.length : start);
  const [comparing, setComparing] = useState(compare);
  const at = (current: number, offset: number) => (current + offset + photos.length) % photos.length;
  useEffect(() => {
    function keyDown(event: KeyboardEvent) {
      if (event.target instanceof HTMLSelectElement) return;
      if (event.key === "ArrowLeft") setLeft(value => at(value, -1));
      if (event.key === "ArrowRight") setLeft(value => at(value, 1));
    }
    window.addEventListener("keydown", keyDown);
    return () => window.removeEventListener("keydown", keyDown);
  });
  function photoTitle(photo: Photo) {
    const plant = data.plants.find(row => row.id === photo.plantId);
    const from = ageFrom || plant?.sprout || plant?.germination;
    const age = from ? daysBetween(from, photo.date) : null;
    return dateLabel(photo.date, { month: "short", day: "numeric", year: "numeric" }) + (age !== null && age >= 0 ? ` · Day ${age}` : "") + (photo.caption ? " · " + photo.caption : "");
  }
  return <Dialog title={comparing ? "Compare photographs" : "Photograph viewer"} close={close} wide>
    <div className="photo-viewer">
      <div ref={fullscreenTarget} className={`viewer-grid ${comparing ? "viewer-compare" : ""}`}>{(comparing ? [left, right] : [left]).map((index, pane) => {
        const photo = photos[index];
        return <figure key={pane}><img src={photoUrl(photo, true)} alt={photo.caption || "Cultivation photograph"} /><figcaption>{photoTitle(photo)}</figcaption>
          {comparing && <select value={index} aria-label={pane ? "Right photograph" : "Left photograph"} onChange={e => (pane ? setRight : setLeft)(Number(e.target.value))}>{photos.map((row, i) => <option key={row.id} value={i}>{photoTitle(row)}</option>)}</select>}
        </figure>;
      })}</div>
      <div className="viewer-actions">
        <div className="section-actions"><Button size="icon" variant="secondary" aria-label="Previous photograph" disabled={photos.length < 2} onClick={() => setLeft(at(left, -1))}><ChevronLeft size={17} /></Button><Button size="icon" variant="secondary" aria-label="Next photograph" disabled={photos.length < 2} onClick={() => setLeft(at(left, 1))}><ChevronRight size={17} /></Button></div>
        <div className="section-actions"><Button variant="secondary" size="small" onClick={() => onEdit(photos[left].id)}>Edit details</Button>{canFullscreen && <Button variant="secondary" size="small" onClick={() => { void fullscreenTarget.current?.requestFullscreen().catch(() => window.open(photoUrl(photos[left], true), "_blank", "noopener,noreferrer")); }}>Full screen</Button>}{photos.length > 1 && <Button variant="secondary" size="small" onClick={() => setComparing(!comparing)}>{comparing ? "Single photo" : "Compare"}</Button>}<Button asChild variant="secondary" size="small"><a href={photoUrl(photos[left], true)} target="_blank" rel="noreferrer">Open original</a></Button></div>
      </div>
    </div>
  </Dialog>;
}

export function Workspace({ initial, initialRoute, initialDate }: { initial: WorkspaceData; initialRoute: Route; initialDate: string }) {
  const [data, setData] = useState(initial);
  const [route, setRoute] = useState<Route>(initialRoute);
  const [form, setForm] = useState<WorkspaceForm | null>(null);
  const [formVersion, setFormVersion] = useState(0);
  const [sidebar, setSidebar] = useState(false);
  const [search, setSearch] = useState(false);
  const [query, setQuery] = useState("");
  const [notifications, setNotifications] = useState(false);
  const [duePopup, setDuePopup] = useState(false);
  const [reminderError, setReminderError] = useState("");
  const [rescheduling, setRescheduling] = useState<string | null>(null);
  const [checkAgainDate, setCheckAgainDate] = useState("");
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">("unsupported");
  const [viewer, setViewer] = useState<{ photos: Photo[]; start: number; compare: boolean; ageFrom?: string } | null>(null);
  const [today, setToday] = useState(initialDate);
  const [now, setNow] = useState(initialDate + "T00:00");

  useEffect(() => {
    const onLocation = () => { setRoute(currentRoute()); setSidebar(false); };
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !document.querySelector("dialog[open]")) { event.preventDefault(); setSearch(true); }
    };
    onLocation();
    setToday(dateKey());
    setNow(dateTimeKey());
    if ("Notification" in window) setNotificationPermission(Notification.permission);
    window.addEventListener("popstate", onLocation);
    window.addEventListener("keydown", onKey);
    const dateTimer = window.setInterval(() => { setToday(dateKey()); setNow(dateTimeKey()); }, 60000);
    return () => { window.removeEventListener("popstate", onLocation); window.removeEventListener("keydown", onKey); window.clearInterval(dateTimer); };
  }, []);

  const dueReminders = data.reminders.filter(row => !row.done && (row.date.includes("T") ? row.date <= now : row.date <= today));
  const dueIds = dueReminders.map(row => row.id).join(",");
  useEffect(() => {
    if (!dueIds || form || viewer || search || notifications) return;
    const key = `growsuite:reminder-popup:${today}`;
    const seen = new Set(JSON.parse(localStorage.getItem(key) || "[]") as string[]);
    const fresh = dueIds.split(",").filter(id => !seen.has(id));
    if (fresh.length) {
      localStorage.setItem(key, JSON.stringify([...seen, ...fresh]));
      setDuePopup(true);
      setNotifications(true);
    }
  }, [dueIds, today, form, viewer, search, notifications]);
  useEffect(() => {
    if (notificationPermission !== "granted" || !dueIds) return;
    const key = `growsuite:system-notification:${today}`;
    const seen = new Set(JSON.parse(localStorage.getItem(key) || "[]") as string[]);
    const fresh = dueReminders.filter(row => !seen.has(row.id));
    if (!fresh.length) return;
    localStorage.setItem(key, JSON.stringify([...seen, ...fresh.map(row => row.id)]));
    for (const row of fresh) {
      try {
        const notice = new Notification(row.title, { body: row.notes || `Due ${reminderDateLabel(row.date)}`, tag: `growsuite-${row.id}` });
        notice.onclick = () => { window.focus(); setDuePopup(false); setNotifications(true); notice.close(); };
      } catch { /* The in-app reminder remains available if this browser cannot show system notifications. */ }
    }
  }, [dueIds, today, notificationPermission]);

  const go = (view: View, id?: string) => {
    if (route.view !== view || route.id !== id) {
      history.pushState(null, "", urlFor(view, id));
      window.scrollTo({ top: 0, behavior: "instant" });
      setRoute({ view, id });
    }
    setSidebar(false);
    setSearch(false);
    setNotifications(false);
  };
  const open = (next: WorkspaceForm) => { setForm(next); setFormVersion(value => value + 1); };
  const showPhotos = (photos: Photo[], start = 0, compare = false, ageFrom?: string) => { if (photos.length) setViewer({ photos, start, compare, ageFrom }); };
  async function mutate(action: string, values: Record<string, unknown> | FormData) {
    const multipart = values instanceof FormData;
    const response = await fetch("/api/workspace", { method: "POST", headers: multipart ? undefined : { "Content-Type": "application/json" }, body: multipart ? values : JSON.stringify({ action, input: values }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not save. Try again.");
    setData(result.data);
    return result.id ?? null;
  }
  const Page = pages[route.view];
  const pending = data.reminders.filter(row => !row.done);
  const openReminders = () => {
    localStorage.setItem(`growsuite:reminder-popup:${today}`, JSON.stringify(dueReminders.map(row => row.id)));
    setDuePopup(false);
    setReminderError("");
    setNotifications(true);
  };
  const closeReminders = () => { setNotifications(false); setDuePopup(false); setReminderError(""); setRescheduling(null); };
  const logWatering = (plantId: string) => { closeReminders(); open({ kind: "journal", defaults: { category: "Watering", plantIds: [plantId] } }); };
  async function checkLater(id: string) {
    setReminderError("");
    try { await mutate("rescheduleReminder", { id, date: checkAgainDate }); setRescheduling(null); }
    catch (error) { setReminderError(error instanceof Error ? error.message : "Could not move the check-in."); }
  }
  async function enableSystemNotifications() {
    if (!("Notification" in window)) return;
    try { setNotificationPermission(await Notification.requestPermission()); }
    catch { setReminderError("Your browser could not enable system notifications."); }
  }
  const matches = query.trim().toLowerCase();
  const results = [
    ...data.plants.map(row => ({ id: row.id, title: row.name, detail: row.code, target: "plants" as const, icon: Sprout })),
    ...data.batches.map(row => ({ id: row.id, title: strainName(data, row.strainId), detail: "Seed batch · " + (row.generation || row.seedType), target: "seeds" as const, icon: Wheat })),
    ...data.strains.map(row => ({ id: row.id, title: row.name, detail: "Strain", target: "strains" as const, icon: Dna })),
    ...data.journal.map(row => ({ id: row.id, title: row.title, detail: row.category, target: "journal" as const, icon: BookOpen })),
    ...data.projects.map(row => ({ id: row.id, title: row.name, detail: row.status, target: "projects" as const, icon: FlaskConical })),
    ...data.spaces.map(row => ({ id: row.id, title: row.name, detail: "Growing space", target: "spaces" as const, icon: MapPin })),
  ].filter(row => (row.title + " " + row.detail).toLowerCase().includes(matches)).slice(0, 12);

  return <WorkspaceContext.Provider value={{ data, today, route, go, open, mutate, showPhotos }}>
    <div className="app-shell" data-theme={data.workspace.theme}>
      {sidebar && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setSidebar(false)} />}
      <aside className={`sidebar ${sidebar ? "sidebar-open" : ""}`}>
        <a className="brand" href={urlFor("overview")} onClick={event => { event.preventDefault(); go("overview"); }}>
          <span className="brand-icon"><Sprout size={23} strokeWidth={1.8} /></span><span><strong>GrowSuite</strong><small>CULTIVATION WORKSPACE</small></span>
        </a>
        <button className="mobile-close icon-action" aria-label="Close navigation" onClick={() => setSidebar(false)}><X size={21} /></button>
        <nav aria-label="Main navigation">{nav.map(group => <div className="nav-group" key={group.heading}>
          <div className="nav-heading">{group.heading}</div>
          {group.links.map(([view, label, Icon]) => {
            const active = view === route.view || view === "genetics" && route.view === "strains";
            return <a key={view} href={urlFor(view)} aria-current={active ? "page" : undefined} className={active ? "nav-link active" : "nav-link"} onClick={event => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); go(view); } }}><Icon size={19} strokeWidth={1.7} /><span>{label}</span></a>;
          })}
        </div>)}</nav>
        <div className="sidebar-foot"><span className="local-icon"><LockKeyhole size={15} /></span><div><strong>Local workspace</strong><small>Self-hosted storage</small></div></div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="topbar-left"><Button size="icon" variant="ghost" className="mobile-menu" aria-label="Open navigation" onClick={() => setSidebar(true)}><Menu size={22} /></Button><span className="breadcrumb"><span>Workspace</span><ChevronRight size={13} /><strong>{titles[route.view]}</strong></span></div>
          <div className="topbar-right">
            <button className="global-search" aria-label="Search workspace" onClick={() => { setQuery(""); setSearch(true); }}><Search size={17} /><span>Search workspace</span><kbd>Ctrl K</kbd></button>
            <span className="topbar-divider" />
            <button className="notifications icon-action" aria-label="Reminders" onClick={openReminders}><Bell size={19} />{pending.length > 0 && <span />}</button>
            <button className="workspace-avatar" aria-label="Workspace settings" onClick={() => go("settings")}><Leaf size={17} /></button>
          </div>
        </header>
        <main className="main-content" id="main-content"><Page key={route.view} strainsOnly={route.view === "strains"} /></main>
      </div>
      {form && <RecordForm key={formVersion} form={form} close={() => setForm(null)} />}
      {viewer && <PhotosDialog data={data} {...viewer} close={() => setViewer(null)} onEdit={id => { setViewer(null); open({ kind: "photo", id }); }} />}
      {search && <Dialog title="Search workspace" close={() => setSearch(false)}><div className="search-dialog">
        <label className="filter-search"><Search size={18} /><input autoFocus aria-label="Search workspace records" placeholder="Search plants, strains, projects…" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <div className="search-results">{results.map(({ id, title, detail, target, icon: Icon }) => <button className="simple-row" key={target + id} onClick={() => go(target, id)}><Icon size={18} /><span><strong>{title}</strong><small>{detail}</small></span><ChevronRight size={15} /></button>)}{!results.length && <p className="muted">No matching records.</p>}</div>
      </div></Dialog>}
      {notifications && <Dialog title={duePopup ? "Reminders due" : "Reminders"} close={closeReminders}><div className="search-dialog">
        {(duePopup ? dueReminders : pending).map(row => <div className="reminder-dialog-row" key={row.id}><button className="simple-row" onClick={() => { closeReminders(); open({ kind: "reminder", id: row.id }); }}><CalendarDays size={18} /><span><strong>{row.title}</strong><small>{reminderDateLabel(row.date)}{row.notes ? " · " + row.notes : ""}{row.repeatCount > 0 ? ` · Every ${row.repeatDays} ${row.repeatDays === 1 ? "day" : "days"} · ${row.repeatCount} ${row.repeatCount === 1 ? "repeat" : "repeats"} left` : ""}</small></span><ChevronRight size={15} /></button>{row.kind === "Watering" && row.plantId ? <div className="watering-checkin-actions"><Button size="small" onClick={() => logWatering(row.plantId!)}><Droplets size={15} /> Watered</Button><Button size="small" variant="secondary" onClick={() => { setRescheduling(row.id); setCheckAgainDate(shiftDate(today, 1)); }}>Check later</Button></div> : <Button size="small" variant="secondary" aria-label={`Complete ${row.title}`} onClick={() => { setReminderError(""); void mutate("toggleReminder", { id: row.id, done: true }).catch(error => setReminderError(error.message)); }}><Check size={15} /> Done</Button>}{rescheduling === row.id && <div className="check-again"><label>Check again on <input type="date" min={shiftDate(today, 1)} value={checkAgainDate} onChange={event => setCheckAgainDate(event.target.value)} /></label><Button size="small" onClick={() => { void checkLater(row.id); }}>Save date</Button><Button size="small" variant="secondary" onClick={() => setRescheduling(null)}>Cancel</Button></div>}</div>)}
        {!(duePopup ? dueReminders : pending).length && <p className="muted">No pending reminders.</p>}
        {reminderError && <p className="form-error" role="alert">{reminderError}</p>}
        {notificationPermission === "default" && <div className="reminder-permission"><p>Get system pop-ups for due reminders while GrowSuite is open.</p><Button size="small" variant="secondary" onClick={() => { void enableSystemNotifications(); }}><Bell size={15} /> Enable notifications</Button></div>}
        {notificationPermission === "denied" && <p className="muted reminder-permission">System notifications are blocked in your browser settings.</p>}
        <footer className="dialog-footer"><Button variant="secondary" onClick={() => go("calendar")}>Open calendar</Button><Button onClick={() => { closeReminders(); open({ kind: "reminder" }); }}><Plus size={17} /> Add reminder</Button></footer>
      </div></Dialog>}
    </div>
  </WorkspaceContext.Provider>;
}
