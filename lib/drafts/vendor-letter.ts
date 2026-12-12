import { generateDraft } from "./generate.ts";
import type { GeneratedDraft } from "./types.ts";
import { recipientCandidate } from "./vendor-letter-copy.ts";
import { contactStopLabel, type CatalogResult } from "../workspace/catalog-core.ts";

export const MANUAL_LETTER_NOTICE = "本頁沒有代為寄送、沒有自動保存草稿，也沒有登錄寄件結果。離開頁面會失去編輯內容；寄送後應由授權人員在社團資料庫手動登錄。";
export const MANUAL_APPROVAL_NOTICE = "複製不代表核准。請由具權限人員逐封確認內容、收件對象及附件，再自行使用 Gmail 寄送。";

export interface VendorLetter {
  readonly vendorId: string;
  readonly vendorName: string;
  readonly contactName: string;
  readonly contactMethod: string;
  readonly contactInfo: string;
  readonly sourceEmail: string;
  /** 只代表完整格式檢查通過，不代表存在、有效窗口或已取得聯絡同意。 */
  readonly recipientCandidate: string | null;
  readonly activityId: string;
  readonly activityName: string;
  readonly draft: GeneratedDraft;
}
export type VendorLetterResult = { status: "ready"; letter: VendorLetter } |
  { status: "no_vendor" | "vendor_not_found" | "activity_not_found" | "contact_blocked" | "incomplete" } |
  { status: Exclude<CatalogResult["status"], "ready"> };

/** result 必須由正式 getWorkspaceCatalog 取得；選擇 ID 只用來查該社團已授權資料。 */
export function prepareVendorLetter(result: CatalogResult, vendorId: string, activityId = ""): VendorLetterResult {
  if (result.status !== "ready") return { status: result.status };
  if (!result.user.clubId) return { status: "no_club" };
  if (result.user.role !== "member" && result.user.role !== "pr_lead") return { status: "forbidden" };
  if (!vendorId) return { status: "no_vendor" };
  const vendor = result.catalog.vendors.rows.find(row => row.id === vendorId);
  if (!vendor) return { status: "vendor_not_found" };
  if (contactStopLabel(vendor) !== "未標記停止") return { status: "contact_blocked" };
  const activity = activityId ? result.catalog.activities.rows.find(row => row.id === activityId) : undefined;
  if (activityId && !activity) return { status: "activity_not_found" };
  const vendorName = vendor.values["廠商名稱"]?.trim();
  if (!vendorName || (activity && !activity.values["活動名稱"]?.trim())) return { status: "incomplete" };
  const contactName = vendor.values["聯絡窗口"]?.trim() || "公關負責人";
  const activityName = activity?.values["活動名稱"]?.trim() || "";
  // 缺少社團名稱／簽名不臆造；缺少活動內容也不補造日期、需求或附件。
  const activityIntro = activity
    ? `我們正在籌備「${activityName}」，誠摯邀請貴單位洽談活動贊助或合作。${activity.values["活動日期"]?.trim() ? `\n活動日期：${activity.values["活動日期"].trim()}` : ""}${activity.values["活動簡介"]?.trim() ? `\n活動簡介：${activity.values["活動簡介"].trim()}` : ""}${activity.values["合作需求"]?.trim() ? `\n合作需求：${activity.values["合作需求"].trim()}` : ""}`
    : "我們希望與貴單位洽談社團活動贊助或合作，邀請您進一步交流。";
  const generated = generateDraft({
    kind: "initial_invitation", subject: activity ? "{{活動名稱}}｜{{廠商名稱}}合作邀約" : "{{廠商名稱}}｜社團合作邀約",
    body: "{{廠商名稱}} {{聯絡窗口}}您好：\n\n{{活動介紹}}\n\n若您有興趣，歡迎回覆，我們將進一步提供合作資訊，並討論適合的合作方式。\n\n感謝您的時間，期待有機會合作。\n\n[請補上社團名稱、寄件人姓名與聯絡方式]",
  }, { 廠商名稱: vendorName, 聯絡窗口: contactName, 活動名稱: activityName, 活動介紹: activityIntro });
  if (!generated.ok) return { status: "incomplete" };
  const sourceEmail = vendor.values.Email ?? "";
  return { status: "ready", letter: { vendorId, vendorName, contactName,
    contactMethod: vendor.values["主要聯絡方式"] || "未確認", contactInfo: vendor.values["主要聯絡資訊"] || vendor.values["電話"] || "",
    sourceEmail, recipientCandidate: recipientCandidate(sourceEmail), activityId, activityName, draft: generated.draft } };
}
