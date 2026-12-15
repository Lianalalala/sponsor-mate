// /import 畫面共用的樣式：全部來自 M1 設計系統（components/ui），不寫死色碼。

import { buttonClass, controlClass } from "@/components/ui";

export const buttonPrimary = buttonClass("primary");
export const buttonSecondary = buttonClass("secondary");
export const buttonQuiet = buttonClass("ghost");
/** 原生 select／input 用跟 components/ui 的 Input 一樣的外觀 */
export const selectBox = `${controlClass} h-8 w-auto px-2.5`;
export const alertBox = "rounded-card border border-red-bg bg-red-bg/60 px-3 py-2.5 text-table text-text";
export const warnBox = "rounded-card border border-orange-bg bg-orange-bg/50 px-3 py-2.5 text-table text-text";
export const muted = "text-text-muted";
/** 文字連結 */
export const textLink = "text-text underline underline-offset-2 hover:text-rose-strong";
