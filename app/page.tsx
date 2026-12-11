import { Workspace } from "@/components/workspace";
import type { View } from "@/components/state";
import { dateKey } from "@/lib/domain";
import { loadWorkspace } from "@/lib/workspace";
import { cookies } from "next/headers";
import { SESSION_COOKIE, sessionRole } from "@/lib/auth-session";

export const dynamic = "force-dynamic";
const views: View[] = ["overview", "plants", "seeds", "genetics", "projects", "journal", "spaces", "calendar", "analytics", "settings", "strains"];

export default async function Home({ searchParams }: { searchParams: Promise<{ view?: string; id?: string }> }) {
  const { view, id } = await searchParams;
  const page = views.includes(view as View) ? view as View : "overview";
  const cookieStore = await cookies();
  const role = process.env.GROWSUITE_AUTH_ENABLED === "true" && process.env.GROWSUITE_AUTH_SECRET
    ? await sessionRole(cookieStore.get(SESSION_COOKIE)?.value, process.env.GROWSUITE_AUTH_SECRET, process.env.GROWSUITE_VIEWER_PASSWORD_HASH) : "owner";
  return <Workspace initial={await loadWorkspace(role === "viewer")} initialDate={dateKey()} initialRoute={{ view: page, id: typeof id === "string" ? id : undefined }} readOnly={role === "viewer"} />;
}
