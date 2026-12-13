import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  HELP_TEXT, findTodo, nextTodo, parseCommand, respondToText, startAction, startFollowUp, startReplyLog, startRevise,
} from "./actions.ts";
import { memberPageData as data } from "./mock-data.ts";

const WELCOME = "act-welcome-2026";
const XMAS = "act-xmas-ball";

describe("startAction（按鈕）", () => {
  it("催信：帶出草稿卡片，算出這是第幾次聯絡，並對應到待辦", () => {
    const turn = startFollowUp(data, "v-qinghe-bento", WELCOME);
    assert.equal(turn.userText, "催信・青禾便當（2026 迎新）");
    assert.match(turn.assistantText, /第 3 次聯絡，距上次寄信 8 天/);
    assert.equal(turn.card?.type, "mail");
    assert.equal(turn.todoId, "todo-1");
  });

  it("修改草稿：帶出公關長留言", () => {
    const turn = startRevise(data, "v-dawn-cafe", XMAS);
    assert.match(turn.assistantText, /企劃書附件請換成 v3/);
    assert.equal(turn.card?.type, "mail");
  });

  it("補登回覆：出現貼上回覆的框，不是信件卡片", () => {
    const turn = startReplyLog(data, "v-shanlan", WELCOME);
    assert.deepEqual(turn.card, { type: "reply", vendorId: "v-shanlan", activityId: WELCOME, vendorName: "山嵐文具" });
  });

  it("沒有草稿時不出卡片，說明找不到", () => {
    const turn = startAction(data, "followup", "v-wood-books", XMAS);
    assert.equal(turn.card, null);
    assert.match(turn.assistantText, /還沒有木與森書店的催信草稿/);
  });
});

describe("parseCommand／respondToText（打字）", () => {
  it("打字和按鈕走同一個函式，結果一樣（只差使用者那句話）", () => {
    const typed = respondToText(data, "幫我催信 青禾便當");
    const pressed = startAction(data, "followup", "v-qinghe-bento", WELCOME);
    assert.deepEqual({ ...typed, userText: "" }, { ...pressed, userText: "" });
    assert.equal(typed.userText, "幫我催信 青禾便當");
  });

  it("各種說法都認得", () => {
    assert.deepEqual(parseCommand(data, "起草邀約 晨光飲料"), { kind: "invite", vendorId: "v-morning-drink", activityId: WELCOME });
    assert.deepEqual(parseCommand(data, "晨曦咖啡的草稿要修改草稿"), { kind: "revise", vendorId: "v-dawn-cafe", activityId: XMAS });
    assert.deepEqual(parseCommand(data, "補登山嵐文具的回覆"), { kind: "reply", vendorId: "v-shanlan", activityId: WELCOME });
  });

  it("缺動作或缺廠商就回說明，不亂猜", () => {
    assert.equal(parseCommand(data, "青禾便當"), null);
    assert.equal(parseCommand(data, "催信"), null);
    const turn = respondToText(data, "今天天氣如何");
    assert.equal(turn.assistantText, HELP_TEXT);
    assert.equal(turn.card, null);
  });
});

describe("nextTodo／findTodo", () => {
  it("下一件是日期最早、還沒做的", () => {
    assert.equal(nextTodo(data.todos, new Set())?.id, "todo-1");
    assert.equal(nextTodo(data.todos, new Set(["todo-1"]))?.id, "todo-2");
    assert.equal(nextTodo(data.todos, new Set(["todo-1", "todo-2", "todo-3"]))?.id, "todo-4");
  });

  it("全部做完回 null", () => {
    assert.equal(nextTodo(data.todos, new Set(data.todos.map((t) => t.id))), null);
  });

  it("從廠商列按的動作也找得到對應的待辦", () => {
    assert.equal(findTodo(data.todos, "invite", "v-morning-drink", WELCOME)?.id, "todo-4");
    assert.equal(findTodo(data.todos, "followup", "v-morning-drink", WELCOME), undefined);
  });
});
