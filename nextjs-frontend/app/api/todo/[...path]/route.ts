import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

// Only expose the Daymark API paths; keep JWT and backend base URL server-side.
async function proxyTodo(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const joined = path.join("/");
  const isAllowed =
    (request.method === "GET" && /^(workspace|tags)$/.test(joined)) ||
    (request.method === "POST" && /^(tasks|projects|tags|offline\/task-operations)$/.test(joined)) ||
    (request.method === "PUT" && joined === "organizer") ||
    (request.method === "PATCH" && /^tasks\/[0-9a-f-]{36}\/completion$/i.test(joined)) ||
    (["PUT", "DELETE"].includes(request.method) && /^(tasks|projects|tags)\/[0-9a-f-]{36}$/i.test(joined));
  if (!isAllowed) return NextResponse.json({ detail: "Not found" }, { status: 404 });
  // Cookie-based mutations must originate from this application.
  if (request.method !== "GET" && request.headers.get("origin") !== request.nextUrl.origin) {
    return NextResponse.json({ detail: "Invalid origin" }, { status: 403 });
  }
  const token = (await cookies()).get("accessToken")?.value;
  if (!token) return NextResponse.json({ detail: "Sign in required" }, { status: 401 });
  const base = process.env.API_BASE_URL;
  if (!base) return NextResponse.json({ detail: "Backend not configured" }, { status: 503 });
  try {
    const response = await fetch(`${base.replace(/\/$/, "")}/todos/${joined}`, {
      method: request.method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: ["PUT", "POST", "PATCH"].includes(request.method) ? await request.text() : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    return new NextResponse(response.status === 204 ? null : await response.text(), {
      status: response.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ detail: "Backend unavailable" }, { status: 502 });
  }
}

export { proxyTodo as GET, proxyTodo as POST, proxyTodo as PUT, proxyTodo as PATCH, proxyTodo as DELETE };
