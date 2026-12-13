"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { hasImportCounts, importProblem } from "@/lib/import/client-result";

type Field = "廠商名稱" | "聯絡方式" | "Email" | "電話" | "其他聯絡管道" | "聯絡窗口" | "窗口職稱" | "產業類別" | "備註";
type Mapping = Record<Field, number | null>;
interface SheetInfo {
  sheetName: string | null;
  headers: string[];
  rowCount: number;
  preview: string[][];
  guess: Mapping;
}
interface Stats {
  totalRows: number;
  created: number;
  mergedRows: number;
  skippedNoName: number;
  skippedExisting: number;
}
interface Sample {
  name: string;
  method: string;
  email: string;
  phone: string;
  other: string;
  contact: string;
}

const FIELD_HELP: Record<Field, string> = {
  廠商名稱: "必填",
  聯絡方式: "Email、電話、LINE 混在一起的欄位，系統會每一格自動拆開",
  產業類別: "",
  聯絡窗口: "對方的聯絡人",
  窗口職稱: "",
  Email: "",
  電話: "",
  其他聯絡管道: "LINE、IG、官網、表單等",
  備註: "",
};

const btn = "rounded-lg px-5 py-2.5 font-medium disabled:opacity-60";
const primary = `${btn} bg-rose-strong text-white hover:bg-rose-hover`;
const secondary = `${btn} border border-line-strong bg-white text-ink hover:bg-cream`;

class ImportReplyError extends Error {
  readonly data: unknown;
  readonly status: number;
  constructor(data: unknown, status: number) {
    super(importProblem(data, status, false).message);
    this.data = data; this.status = status;
  }
}

async function post(url: string, form: FormData) {
  const res = await fetch(url, { method: "POST", body: form });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || typeof body !== "object" || body.ok === false) throw new ImportReplyError(body, res.status);
  return body;
}

export default function VendorImport() {
  const [file, setFile] = useState<File | null>(null);
  const [fields, setFields] = useState<Field[]>([]);
  const [sheets, setSheets] = useState<SheetInfo[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [check, setCheck] = useState<{ stats: Stats; sample: Sample[] } | null>(null);
  const [done, setDone] = useState<Stats | null>(null);
  const [busy, setBusy] = useState<"" | "read" | "check" | "write">("");
  const [error, setError] = useState("");
  const [adjusting, setAdjusting] = useState(false);
  const [writeBlocked, setWriteBlocked] = useState(false);
  const writeGate = useRef<"idle" | "writing" | "blocked" | "done">("idle");

  const sheet = sheets[sheetIndex];

  async function readFile(next: File) {
    if (writeGate.current !== "idle") return;
    setFile(next);
    setSheets([]);
    setCheck(null);
    setError("");
    setBusy("read");
    try {
      const form = new FormData();
      form.set("file", next);
      const body = await post("/api/import/vendors/read", form);
      setFields(body.fields);
      setSheets(body.sheets);
      setSheetIndex(0);
      const guess: Mapping | null = body.sheets[0]?.guess ?? null;
      setMapping(guess);
      setBusy("");
      // 對應是系統自動做的，選完檔案直接算結果；公關長不用先看下拉選單
      if (guess && guess.廠商名稱 !== null) await commit(true, next, 0, guess);
      else setAdjusting(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function commit(dryRun: boolean, f = file, index = sheetIndex, map = mapping) {
    if (!f || !map || writeGate.current !== "idle") return;
    if (!dryRun) writeGate.current = "writing";
    setError("");
    setBusy(dryRun ? "check" : "write");
    try {
      const form = new FormData();
      form.set("file", f);
      form.set("sheetIndex", String(index));
      form.set("mapping", JSON.stringify(map));
      if (dryRun) form.set("dryRun", "1");
      const body = await post("/api/import/vendors/commit", form);
      if (body.ok !== true || body.dryRun !== dryRun || !hasImportCounts(body.stats,
        ["totalRows", "created", "mergedRows", "skippedNoName", "skippedExisting"]) || (dryRun && !Array.isArray(body.sample))) {
        throw new ImportReplyError(null, 200);
      }
      if (dryRun) setCheck({ stats: body.stats, sample: body.sample });
      else { writeGate.current = "done"; setDone(body.stats); }
    } catch (e) {
      const problem = importProblem(e instanceof ImportReplyError ? e.data : null, e instanceof ImportReplyError ? e.status : 0, !dryRun);
      setError(problem.message);
      if (problem.kind === "needs_review") { writeGate.current = "blocked"; setWriteBlocked(true); }
      else if (!dryRun) writeGate.current = "idle";
    } finally {
      setBusy("");
    }
  }

  const used = useMemo(() => new Set(Object.values(mapping ?? {}).filter((v): v is number => v !== null)), [mapping]);

  if (done) {
    return (
      <section className="mt-6 rounded-2xl border border-line bg-white px-6 py-10 text-center">
        <p className="text-lg font-medium">已匯入 {done.created} 家廠商</p>
        <p className="mt-2 text-sm text-ink-muted">
          同名合併 {done.mergedRows} 列・沒有廠商名稱跳過 {done.skippedNoName} 列・資料庫已有 {done.skippedExisting} 家沒有重複寫入
        </p>
        <Link href="/dashboard" className={`${primary} mt-6 inline-block`}>回首頁看廠商</Link>
      </section>
    );
  }

  return (
    <div className="mt-6 space-y-6">
      {error && <p role="alert" className="rounded-lg border-l-4 border-[#B3261E] bg-[#FBECEA] px-4 py-3 text-sm">{error}</p>}

      <section className="rounded-2xl border border-line bg-white px-5 py-5">
        <p className="font-medium">1. 選擇檔案</p>
        <p className="mt-1 text-sm text-ink-muted">支援 .xlsx 和 .csv，最大 4 MB。檔案只在處理時讀取，不會存下來。</p>
        <label className={`${secondary} mt-4 inline-block cursor-pointer`}>
          {busy === "read" ? "讀取中…" : file ? `重新選擇（目前：${file.name}）` : "選擇檔案"}
          <input
            type="file"
            accept=".xlsx,.csv"
            className="sr-only"
            disabled={busy !== "" || writeBlocked}
            onChange={(e) => {
              const next = e.target.files?.[0];
              if (next) void readFile(next);
              e.target.value = "";
            }}
          />
        </label>
      </section>

      {sheet && mapping && (
        <section className="rounded-2xl border border-line bg-white px-5 py-5">
          <p className="font-medium">2. 系統自動對應的欄位</p>
          <ul className="mt-3 space-y-1 text-sm">
            {fields.filter((f) => mapping[f] !== null).map((f) => (
              <li key={f}>
                <span className="text-ink-muted">{sheet.headers[mapping[f]!] || `第 ${mapping[f]! + 1} 欄`}</span>
                <span className="mx-2 text-ink-faint">→</span>
                <span>{f}</span>
                {f === "聯絡方式" && <span className="ml-2 text-xs text-ink-muted">（每一格自動分成 Email、電話、其他聯絡管道）</span>}
              </li>
            ))}
          </ul>
          {mapping.廠商名稱 === null && <p className="mt-3 text-sm text-[#B4361F]">找不到「廠商名稱」在哪一欄，請在下面選一下。</p>}
          {!adjusting && (
            <button type="button" onClick={() => setAdjusting(true)} className="mt-3 text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
              對應有錯？手動調整
            </button>
          )}
          {adjusting && (
          <div className="mt-4 border-t border-line pt-4">
          {sheets.length > 1 && (
            <label className="block text-sm">
              要匯入的分頁
              <select
                value={sheetIndex}
                onChange={(e) => {
                  const i = Number(e.target.value);
                  setSheetIndex(i);
                  setMapping(sheets[i].guess);
                  setCheck(null);
                }}
                className="ml-2 rounded-lg border border-line-strong bg-field px-2 py-1"
              >
                {sheets.map((s, i) => (
                  <option key={i} value={i}>{s.sheetName ?? `分頁 ${i + 1}`}（{s.rowCount} 列）</option>
                ))}
              </select>
            </label>
          )}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {fields.map((field) => (
              <label key={field} className="block text-sm">
                <span>
                  {field} {field === "廠商名稱" && <span className="text-rose-strong">*</span>}
                  {FIELD_HELP[field] && field !== "廠商名稱" && <span className="ml-1 text-xs text-ink-muted">{FIELD_HELP[field]}</span>}
                </span>
                <select
                  value={mapping[field] ?? ""}
                  onChange={(e) => {
                    setMapping({ ...mapping, [field]: e.target.value === "" ? null : Number(e.target.value) });
                    setCheck(null);
                  }}
                  className="mt-1 block w-full rounded-lg border border-line-strong bg-field px-3 py-2"
                >
                  <option value="">{field === "廠商名稱" ? "請選擇" : "不匯入"}</option>
                  {sheet.headers.map((header, i) => (
                    <option key={i} value={i} disabled={used.has(i) && mapping[field] !== i}>
                      {header || `第 ${i + 1} 欄`}{sheet.preview[0]?.[i] ? `（例：${sheet.preview[0][i].slice(0, 20)}）` : ""}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <button type="button" onClick={() => void commit(true)} disabled={busy !== "" || writeBlocked || mapping.廠商名稱 === null} className={`${primary} mt-5`}>
            {busy === "check" ? "計算中…" : "用這個對應重新計算"}
          </button>
          </div>
          )}
          {busy === "check" && !adjusting && <p className="mt-3 text-sm text-ink-muted">正在計算要新增幾家廠商…</p>}
        </section>
      )}

      {check && (
        <section className="rounded-2xl border border-line bg-white px-5 py-5">
          <p className="font-medium">3. 確認後全部匯入</p>
          <ul className="mt-3 space-y-1 text-sm">
            <li>檔案共 {check.stats.totalRows} 列 → <strong className="font-medium">新增 {check.stats.created} 家廠商</strong></li>
            <li className="text-ink-muted">名稱完全相同的合併成一家：{check.stats.mergedRows} 列</li>
            <li className="text-ink-muted">沒有廠商名稱、跳過：{check.stats.skippedNoName} 列</li>
            <li className="text-ink-muted">社團資料庫已經有、不重複寫入：{check.stats.skippedExisting} 家</li>
          </ul>
          {check.sample.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <p className="text-xs text-ink-muted">前 {check.sample.length} 家會寫成這樣：</p>
              <table className="mt-2 w-full min-w-[560px] text-left text-sm">
                <thead className="text-xs text-ink-muted">
                  <tr><th className="py-1 pr-3 font-normal">廠商名稱</th><th className="pr-3 font-normal">主要聯絡方式</th><th className="pr-3 font-normal">Email</th><th className="pr-3 font-normal">電話</th><th className="font-normal">聯絡窗口</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {check.sample.map((s, i) => (
                    <tr key={i}>
                      <td className="py-1.5 pr-3">{s.name}</td>
                      <td className="pr-3">{s.method || <span className="text-ink-faint">待確認</span>}</td>
                      <td className="pr-3">{s.email}</td>
                      <td className="pr-3">{s.phone}</td>
                      <td>{s.contact}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button type="button" onClick={() => void commit(false)} disabled={busy !== "" || writeBlocked || check.stats.created === 0} className={`${primary} mt-5`}>
            {writeBlocked ? "待核對，請勿重送" : busy === "write" ? "匯入中，請不要關閉頁面…" : `全部匯入 ${check.stats.created} 家廠商`}
          </button>
        </section>
      )}
    </div>
  );
}
