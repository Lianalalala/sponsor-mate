import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { compareVendors } from "./proposal.ts";

const v = (name: string, email: string) => ({ name, email, contactName: "" });

describe("compareVendors", () => {
  it("假資料：日安烘焙和日安麵包坊，網域相同、名稱相似", () => {
    assert.deepEqual(compareVendors(v("日安烘焙", "hello@rian.example"), v("日安麵包坊", "service@rian.example")), {
      sameEmailDomain: true, similarName: true,
    });
  });

  it("網域大小寫不同也算相同", () => {
    assert.equal(compareVendors(v("A", "a@Rian.Example"), v("B", "b@rian.example")).sameEmailDomain, true);
  });

  it("一方包含另一方算相似", () => {
    assert.equal(compareVendors(v("晨光", "a@x.example"), v("晨光飲料", "b@y.example")).similarName, true);
  });

  it("完全不同就都不標", () => {
    assert.deepEqual(compareVendors(v("山嵐文具", "a@shan.example"), v("青禾便當", "b@qh.example")), {
      sameEmailDomain: false, similarName: false,
    });
  });

  it("沒有 Email 不算網域相同", () => {
    assert.equal(compareVendors(v("A", ""), v("B", "")).sameEmailDomain, false);
  });
});
