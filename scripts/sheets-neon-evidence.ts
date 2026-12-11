// 離線工具：只產生／檢查驗收紀錄，不讀環境變數、不連 Google／Neon。
import { readFileSync, statSync } from "node:fs";
import { extname } from "node:path";
import { prepareSheetsEvidence, validateSheetsEvidence, type EvidenceMode } from "../lib/acceptance/sheets-neon-evidence.ts";

try {
  const args = process.argv.slice(2);
  let output;
  if (args.length === 2 && args[0] === "--check") {
    // 只讀明確指定的小型 JSON；不接受環境檔，不回顯路徑、輸入或原始例外。
    if (extname(args[1]).toLowerCase() !== ".json" || statSync(args[1]).size > 32_768) throw new Error();
    output = validateSheetsEvidence(JSON.parse(readFileSync(args[1], "utf8").replace(/^\uFEFF/, "")));
  } else {
    if ((args.length !== 2 && args.length !== 4) || args[0] !== "--commit" ||
      (args.length === 4 && args[2] !== "--mode")) throw new Error();
    const mode = args.length === 4 ? args[3] : "controlled_e2e";
    output = prepareSheetsEvidence(args[1], mode as EvidenceMode, new Date().toISOString());
  }
  console.log(JSON.stringify(output, null, 2));
} catch {
  console.error("EVIDENCE_INVALID：請依操作說明使用固定欄位與代號；未輸出輸入內容。");
  process.exitCode = 1;
}
