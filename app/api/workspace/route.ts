import { Prisma } from "@prisma/client";
import { createCsv, exportWorkspace, loadWorkspace } from "@/lib/workspace";
import { mutate, preparePhotos, uploadPhotos } from "@/lib/actions";
import { cookies } from "next/headers";
import { SESSION_COOKIE, sessionRole } from "@/lib/auth-session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.GROWSUITE_AUTH_SECRET;
  const cookieStore = await cookies();
  const readOnly = process.env.GROWSUITE_AUTH_ENABLED === "true" && !!secret &&
    await sessionRole(cookieStore.get(SESSION_COOKIE)?.value, secret, process.env.GROWSUITE_VIEWER_PASSWORD_HASH) === "viewer";
  const params = new URL(request.url).searchParams;
  const format = params.get("format");
  if (!format) return Response.json(await loadWorkspace(readOnly));
  if (!["backup", "csv", "json"].includes(format)) return Response.json({ error: "Unknown export format." }, { status: 400 });
  const data = await exportWorkspace(format === "backup", readOnly);
  const csv = format === "csv";
  const filename = format === "backup" ? "growsuite-backup.json" : `growsuite-records.${format}`;
  return new Response(csv ? createCsv(data.tables, params.get("table")) : JSON.stringify(data, null, 2), {
    headers: { "Content-Type": csv ? "text/csv; charset=utf-8" : "application/json", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  if (process.env.GROWSUITE_AUTH_ENABLED === "true") {
    const secret = process.env.GROWSUITE_AUTH_SECRET;
    if (!secret) return Response.json({ error: "Authentication is unavailable" }, { status: 503 });
    const cookieStore = await cookies();
    const role = await sessionRole(cookieStore.get(SESSION_COOKIE)?.value, secret, process.env.GROWSUITE_VIEWER_PASSWORD_HASH);
    if (role !== "owner") return Response.json({ error: role === "viewer" ? "This login is view only." : "Unauthorized" }, { status: role === "viewer" ? 403 : 401 });
  }
  // Prevent a browser on another origin from submitting changes to a local instance.
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== host)) return Response.json({ error: "Submit changes from the workspace." }, { status: 403 });
  try {
    const multipart = request.headers.get("content-type")?.startsWith("multipart/form-data");
    if (multipart) {
      const form = await request.formData();
      if (form.get("action") === "journal") {
        const result = await mutate("journal", JSON.parse(String(form.get("values") || "{}")), await preparePhotos(form));
        const id = result && typeof result === "object" && "id" in result ? result.id : null;
        return Response.json({ data: await loadWorkspace(), id });
      }
      await uploadPhotos(form);
      return Response.json({ data: await loadWorkspace() });
    }
    const { action, input = {} } = await request.json();
    const result = await mutate(action, input);
    const record = result && typeof result === "object" && "id" in result ? result.id : null;
    return Response.json({ data: await loadWorkspace(), id: record });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      const message = ({ P2002: "This name or identifier is already in use.", P2003: "A linked record could not be found.", P2025: "This record could not be found." } as Record<string, string>)[error.code];
      if (message) return Response.json({ error: message }, { status: 409 });
      console.error(error);
      return Response.json({ error: "The database could not save the changes." }, { status: 500 });
    }
    if (error instanceof Prisma.PrismaClientValidationError) return Response.json({ error: "The submitted record contains invalid fields." }, { status: 400 });
    return Response.json({ error: error instanceof Error ? error.message : "The operation failed." }, { status: 400 });
  }
}
