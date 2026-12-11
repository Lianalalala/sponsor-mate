import { toNextJsHandler } from "better-auth/next-js";

import { getAuth, isAuthConfigured } from "@/lib/auth";
import { handleAuthHttp } from "@/lib/auth-http";

export async function GET(request: Request) {
  return handleAuthHttp(request, { configured: isAuthConfigured,
    handle: request => toNextJsHandler(getAuth()).GET(request), report: code => console.error(`[auth] ${code}`) });
}

export async function POST(request: Request) {
  return handleAuthHttp(request, { configured: isAuthConfigured,
    handle: request => toNextJsHandler(getAuth()).POST(request), report: code => console.error(`[auth] ${code}`) });
}
