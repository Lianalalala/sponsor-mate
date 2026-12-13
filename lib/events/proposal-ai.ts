// 讀企劃書（PDF），整理出②的「活動簡介」「合作需求」，給公關長確認後才寫入。只能在伺服器端 import。
// 也順便抓企劃書裡寫的活動名稱和日期，表單可以先幫忙填；抓不到就留空，不亂猜。
// 模型照社團設定（D-035）；社團還沒填 key 時用我們的。

import { generateText, jsonSchema, Output, type LanguageModel } from "ai";

export interface ProposalFacts {
  name: string | null;
  date: string | null;
  deadline: string | null;
  summary: string;
  needs: string;
}

export async function readProposal(model: LanguageModel, pdf: Uint8Array): Promise<ProposalFacts> {
  const { output } = await generateText({
    model,
    output: Output.object({
      schema: jsonSchema<ProposalFacts>({
        type: "object",
        properties: {
          name: { anyOf: [{ type: "string" }, { type: "null" }] },
          date: { anyOf: [{ type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, { type: "null" }] },
          deadline: { anyOf: [{ type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, { type: "null" }] },
          summary: { type: "string" },
          needs: { type: "string" },
        },
        required: ["name", "date", "deadline", "summary", "needs"],
        additionalProperties: false,
      }),
    }),
    system: [
      "你在幫台灣大學社團的公關部讀活動企劃書，整理成要寫進資料表的欄位。全部用繁體中文。",
      "name：企劃書寫的活動名稱；找不到就 null。",
      "date：活動日期，格式 YYYY-MM-DD；多天活動用第一天；企劃書沒寫年份或找不到就 null，不要猜。",
      "deadline：招商或回覆贊助的截止日期，格式 YYYY-MM-DD；企劃書沒寫就 null，不要用活動日期代替。",
      "summary：活動簡介，100～200 字：活動內容、時間地點、預計參加人數與對象。只寫企劃書裡有的事實。",
      "needs：合作需求，條列廠商可以怎麼合作（例如現金贊助、物資贊助、攤位、曝光方式與回饋）。只寫企劃書裡有的；沒寫就留空字串。",
      "不要編造數字、人數、日期或回饋內容。",
    ].join("\n"),
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: "這是我們這次活動的企劃書，請整理。" },
          { type: "file", mediaType: "application/pdf", data: pdf },
        ],
      },
    ],
  });
  return {
    name: output.name?.trim() || null,
    date: output.date && /^\d{4}-\d{2}-\d{2}$/.test(output.date) ? output.date : null,
    deadline: output.deadline && /^\d{4}-\d{2}-\d{2}$/.test(output.deadline) ? output.deadline : null,
    summary: output.summary.trim(),
    needs: output.needs.trim(),
  };
}
