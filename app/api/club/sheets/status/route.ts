import { getSheetsConnectionStatusResponse } from "@/lib/sheets/connection";

export async function GET(request: Request) {
  return getSheetsConnectionStatusResponse(request);
}
