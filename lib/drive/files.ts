// 社團 Google 雲端硬碟的資料夾與檔案（D-013：drive.file，系統只碰得到自己建立的檔案）。只能在伺服器端 import。
// 檔案和資料夾由系統建立後，社團把資料夾拖到雲端硬碟的其他位置，系統仍存取得到（權限跟著檔案走）。
// 錯誤只回固定代碼，不含 token 或 Google 回應內容。

export class DriveError extends Error {
  readonly code: "authorization" | "request_failed" | "bad_response";
  readonly status?: number;
  constructor(code: DriveError["code"], status?: number) {
    super(code === "authorization" ? "社團 Google 帳號的授權無法使用" : "存取社團雲端硬碟時發生錯誤");
    this.name = "DriveError";
    this.code = code;
    this.status = status;
  }
}

const FOLDER = "application/vnd.google-apps.folder";
const ID = /^[A-Za-z0-9_-]+$/;

async function call(token: string, url: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new DriveError("request_failed");
  }
  if (response.status === 401 || response.status === 403) throw new DriveError("authorization", response.status);
  if (!response.ok) throw new DriveError("request_failed");
  const body = await response.json().catch(() => null);
  if (typeof body !== "object" || body === null) throw new DriveError("bad_response");
  return body as Record<string, unknown>;
}

const idOf = (body: Record<string, unknown>) => {
  if (typeof body.id !== "string" || !ID.test(body.id)) throw new DriveError("bad_response");
  return body.id;
};

export async function createFolder(token: string, name: string, parentId?: string): Promise<string> {
  const body = await call(token, "https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER, ...(parentId ? { parents: [parentId] } : {}) }),
  });
  return idOf(body);
}

/** 在 parentId 底下找系統建過的同名資料夾（drive.file 只看得到系統建的），沒有就建一個 */
export async function findOrCreateFolder(token: string, name: string, parentId: string): Promise<string> {
  const escaped = name.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const q = `mimeType='${FOLDER}' and name='${escaped}' and '${parentId}' in parents and trashed=false`;
  const body = await call(token, `https://www.googleapis.com/drive/v3/files?fields=files(id)&pageSize=1&q=${encodeURIComponent(q)}`);
  const files = Array.isArray(body.files) ? body.files : [];
  const first = files[0] as Record<string, unknown> | undefined;
  if (first && typeof first.id === "string" && ID.test(first.id)) return first.id;
  return createFolder(token, name, parentId);
}

/** 檔案還在不在（被刪或移到垃圾桶就當作不在） */
export async function fileExists(token: string, fileId: string): Promise<boolean> {
  try {
    const body = await call(token, `https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,trashed`);
    return body.trashed !== true;
  } catch (error) {
    if (error instanceof DriveError && error.code === "authorization") throw error;
    return false;
  }
}

/** 把系統建立的檔案移進資料夾（例如把社團資料庫試算表放進「最強一人公關部」） */
export async function moveInto(token: string, fileId: string, folderId: string): Promise<void> {
  const current = await call(token, `https://www.googleapis.com/drive/v3/files/${fileId}?fields=parents`);
  const parents = Array.isArray(current.parents) ? current.parents.filter((p): p is string => typeof p === "string") : [];
  if (parents.includes(folderId)) return;
  const url = new URL(`https://www.googleapis.com/drive/v3/files/${fileId}`);
  url.searchParams.set("addParents", folderId);
  if (parents.length) url.searchParams.set("removeParents", parents.join(","));
  url.searchParams.set("fields", "id");
  await call(token, url.toString(), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" });
}

export async function uploadFile(
  token: string,
  file: { name: string; mimeType: string; parentId: string; bytes: Uint8Array },
): Promise<{ id: string; link: string }> {
  const boundary = `sponsor-mate-${crypto.randomUUID()}`;
  const meta = JSON.stringify({ name: file.name, parents: [file.parentId] });
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${file.mimeType}\r\n\r\n`;
  const tail = `\r\n--${boundary}--`;
  const body = new Blob([head, file.bytes as BlobPart, tail]);
  const result = await call(token, "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink", {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  const id = idOf(result);
  const link = typeof result.webViewLink === "string" ? result.webViewLink : `https://drive.google.com/file/d/${id}/view`;
  return { id, link };
}

/** 下載系統建立的檔案（例如生成草稿時讀企劃書） */
export async function downloadFile(token: string, fileId: string): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new DriveError("request_failed");
  }
  if (response.status === 401 || response.status === 403) throw new DriveError("authorization", response.status);
  if (!response.ok) throw new DriveError("request_failed");
  return new Uint8Array(await response.arrayBuffer());
}
