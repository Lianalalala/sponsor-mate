// Agent 寫客製邀約信（12/11 定：Agent 只做「讀企劃書＋廠商資料 → 每家一封客製草稿」，人工確認後才寄）。
// 只能在伺服器端 import。AI 只寫主旨和內文；收件人、附件、廠商與活動資料都由程式帶入，不讓 AI 決定。

import { generateText, jsonSchema, Output, type LanguageModel } from "ai";

export interface InvitationInput {
  club: { name: string; email: string };
  sender: { name: string; title: string | null };
  event: { name: string; date: string; deadline: string; summary: string; needs: string };
  vendor: { name: string; contactPerson: string | null };
  proposalPdf: Uint8Array | null;
}

export async function writeInvitation(model: LanguageModel, input: InvitationInput): Promise<{ subject: string; body: string }> {
  const facts = [
    `社團：${input.club.name}`,
    `寄件人：${input.sender.name}${input.sender.title ? `（${input.sender.title}）` : ""}`,
    `社團信箱：${input.club.email}`,
    `活動名稱：${input.event.name}`,
    `活動日期：${input.event.date}`,
    input.event.deadline ? `希望回覆的截止日：${input.event.deadline}` : "",
    `活動簡介：${input.event.summary || "（未提供，請從企劃書找）"}`,
    `合作需求與回饋：${input.event.needs || "（未提供，請從企劃書找）"}`,
    `收件廠商：${input.vendor.name}`,
    input.vendor.contactPerson ? `廠商窗口：${input.vendor.contactPerson}` : "廠商窗口：不知道姓名",
  ].filter(Boolean).join("\n");

  const content: ({ type: "text"; text: string } | { type: "file"; mediaType: string; data: Uint8Array })[] = [
    { type: "text", text: `請幫我們寫一封給「${input.vendor.name}」的贊助合作邀請信。\n\n${facts}` },
  ];
  if (input.proposalPdf) content.push({ type: "file", mediaType: "application/pdf", data: input.proposalPdf });

  const { output } = await generateText({
    model,
    output: Output.object({
      schema: jsonSchema<{ subject: string; body: string }>({
        type: "object",
        properties: { subject: { type: "string" }, body: { type: "string" } },
        required: ["subject", "body"],
        additionalProperties: false,
      }),
    }),
    system: [
      "你是台灣大學社團公關部的幹部，要寫一封給廠商的贊助合作邀請信（Email）。全部用繁體中文，語氣正式、有禮、精簡。",
      "subject：主旨，格式像「【社團名稱】活動名稱 合作邀請」，不超過 40 字。",
      "body：純文字內文，不要用 Markdown。結構：稱呼（有窗口姓名就用「○○ 您好」，沒有就用「廠商名稱 您好」）→ 自我介紹社團 → 活動重點（時間、規模、對象）→ 為什麼想邀請這家廠商、這個活動能帶給他們什麼 → 具體的合作方式與回饋（只用企劃書或合作需求裡有的方案）→ 說明附件是完整企劃書，邀請對方回信或約時間討論 → 有截止日就提一下 → 署名。",
      "署名照這個格式：社團名稱 公關部、寄件人姓名（職稱）、社團信箱，各一行。",
      "「為什麼適合這家廠商」只能根據廠商名稱和企劃書合理推想，不要編造廠商過去的合作、數據或任何沒有提供的事實。",
      "不要編造活動的人數、日期、金額、回饋內容；資料裡沒有的就不要寫。不要放任何連結。內文控制在 350～600 字。",
      "中文和數字、英文之間不要加空格（例如寫「2025年1月4日18:30至21:30」「10分鐘」「400至500人」），收信軟體會在空格處把純文字信折行。",
    ].join("\n"),
    messages: [{ role: "user", content }],
  });
  return { subject: tightenCjkSpacing(output.subject.trim()), body: tightenCjkSpacing(output.body.trim()) };
}

// 中文字（含全形標點）跟數字／英文之間的半形空格拿掉：收信軟體會在空格處把純文字信折行（12/12 實際遇到）。
// 只處理 AI 寫的內容；換行和英文單字之間的空格不動。
const CJK = "\\u3000-\\u303f\\u3400-\\u9fff\\uff00-\\uffef";
export function tightenCjkSpacing(text: string): string {
  return text
    .replace(new RegExp(`([${CJK}]) +(?=[0-9A-Za-z])`, "gu"), "$1")
    .replace(new RegExp(`([0-9A-Za-z%]) +(?=[${CJK}])`, "gu"), "$1");
}
