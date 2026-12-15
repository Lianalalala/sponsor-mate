// 取得目前登入的人、他屬於哪個社團、是什麼角色。權限判斷一律走這裡，
// Better Auth 文件提醒只看 cookie 存不存在並不安全，要驗證 session。
// 只能在伺服器端 import。
//
// 角色來自資料庫的成員名單（lib/members-db.ts，D-021）；下面的權限規則跟資料來源無關。

import { getAuth, isAuthConfigured } from "./auth.ts";
import { dbMemberDirectory } from "./members-db.ts";
import { membershipForUser, type MemberDirectory, type MemberRole } from "./members.ts";

export interface CurrentUser {
  /**
   * Better Auth 的 user id，來自已驗證的 Session。
   * 建表等需要「誰在操作」的資料庫函式用它（例如 dbProvisioningStore）；不要傳到前端。
   */
  id: string;
  email: string;
  name: string;
  /** 不在名單上時為 null */
  clubId: string | null;
  /** 不在名單上、或 Email 未驗證時為 null */
  role: MemberRole | null;
  /** 社團名稱（跟成員名單同一次查詢帶出來，給側邊欄用）；查不到或不在名單上時為 null／undefined */
  clubName?: string | null;
}

/** 查 Session 的方式。正式環境是 Better Auth；測試可換成假的，用來計算查詢次數。 */
export type SessionReader = (requestHeaders: Headers) => Promise<{ user: { id: string; email: string; name: string; emailVerified: boolean } } | null>;

const betterAuthSession: SessionReader = (requestHeaders) => getAuth().api.getSession({ headers: requestHeaders });

/**
 * 讀 Session＋查成員名單。每次呼叫都會真的查（API 與「讀完再確認一次權限」需要這樣）；
 * 頁面請用 lib/request-user.ts 的 getRequestUser()，同一個 request 只查一次。
 */
export async function getCurrentUser(
  requestHeaders: Headers,
  directory: MemberDirectory = dbMemberDirectory(),
  readSession: SessionReader = betterAuthSession,
): Promise<CurrentUser | null> {
  if (!isAuthConfigured()) return null;
  const session = await readSession(requestHeaders);
  if (!session) return null;
  const { id, email, name, emailVerified } = session.user;
  const membership = await membershipForUser({ email, emailVerified }, directory);
  return { id, email, name, clubId: membership?.clubId ?? null, role: membership?.role ?? null, clubName: membership?.clubName ?? null };
}

/**
 * 同一個 request 只查一次的版本（核心邏輯，方便測試）。scope 是「這個 request」的識別物件：
 * 正式環境由 React cache() 產生（lib/request-user.ts），測試直接傳物件。
 */
export function createRequestUserLoader(
  load: (requestHeaders: Headers) => Promise<CurrentUser | null> = (h) => getCurrentUser(h),
) {
  const memo = new WeakMap<object, Promise<CurrentUser | null>>();
  return (scope: object, requestHeaders: Headers): Promise<CurrentUser | null> => {
    let pending = memo.get(scope);
    if (!pending) {
      pending = load(requestHeaders);
      // 失敗不快取：下一次呼叫（例如錯誤頁重試）要能重新查
      pending.catch(() => memo.delete(scope));
      memo.set(scope, pending);
    }
    return pending;
  };
}

export type ImportAccess =
  | { allowed: true; user: CurrentUser }
  | { allowed: false; status: 401; reason: "not_signed_in" }
  | { allowed: false; status: 403; reason: "not_pr_lead" };

/**
 * 匯入舊資料（Data washing machine）只開放公關長（D-014）。
 * 名單外、Email 未驗證的人 role 是 null，和組員一樣擋下。
 */
export function importAccessFor(user: CurrentUser | null): ImportAccess {
  if (!user) return { allowed: false, status: 401, reason: "not_signed_in" };
  if (user.role !== "pr_lead" || !user.clubId) return { allowed: false, status: 403, reason: "not_pr_lead" };
  return { allowed: true, user };
}

export async function checkImportAccess(requestHeaders: Headers): Promise<ImportAccess> {
  return importAccessFor(await getCurrentUser(requestHeaders));
}
