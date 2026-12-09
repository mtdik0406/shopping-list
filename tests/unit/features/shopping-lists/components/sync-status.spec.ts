import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { itemId, storeId, uid } from "../../../ids";
import { getButton } from "../../../get-button";
import ItemEditSheet from "@/features/shopping-lists/components/ItemEditSheet.vue";
import ListCard from "@/features/shopping-lists/components/ListCard.vue";
import QuickAddBar from "@/features/shopping-lists/components/QuickAddBar.vue";
import ShoppingScreen from "@/features/shopping-lists/components/ShoppingScreen.vue";
import SyncStatus from "@/features/shopping-lists/components/SyncStatus.vue";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { ListId } from "@/features/shopping-lists/domain/list";
import type { OpId } from "@/features/shopping-lists/domain/op-id";
import type {
  SyncRecord,
  SyncState,
} from "@/features/shopping-lists/domain/sync-record";
import { currentToast, dismissToast } from "@/shared/components/toast";

const OFFLINE = "オフラインのため使えません";

afterEach(() => {
  if (currentToast.value) dismissToast(currentToast.value.id);
  document.body.innerHTML = "";
});

const milk: ListItem = {
  id: itemId("i1"),
  name: "牛乳",
  quantity: 1,
  assigneeUid: uid("a"),
  purchased: false,
  createdAt: new Date(1),
  lastOpId: "a:op",
};

const none: SyncState = {
  offline: false,
  unsent: 0,
  sending: false,
  failed: 0,
  unreflected: [],
  unknown: [],
};

const unknownRecord: SyncRecord = {
  opId: "a:1" as OpId,
  launchId: "t1",
  groupId: "g1" as GroupId,
  listId: "l1" as ListId,
  itemId: milk.id,
  listName: "11月23日（月）",
  itemName: "牛乳",
  purchased: true,
  before: false,
  state: "unknown",
  reason: null,
  reverted: false,
  queued: true,
};

const bars = (wrapper: ReturnType<typeof mount>) =>
  wrapper.findAll("[role=status]").map((b) => b.text().replace(/\s+/g, " "));

describe("同期状態の帯（ui.md 6.1・6.2）", () => {
  it.each([
    [{ ...none }, []],
    [{ ...none, offline: true }, ["オフライン"]],
    [{ ...none, offline: true, unsent: 2 }, ["オフライン（未送信 2）"]],
    [{ ...none, sending: true, unsent: 1 }, ["送信中…"]],
    [{ ...none, failed: 3 }, ["3件 送信失敗 再試行"]],
    [{ ...none, unknown: [unknownRecord] }, ["1件 反映を確かめられません確認"]],
  ])("%j なら %j", (state, expected) => {
    expect(bars(mount(SyncStatus, { props: { state } }))).toEqual(expected);
  });

  it("［再試行］で照合をやり直させる", async () => {
    const wrapper = mount(SyncStatus, {
      props: { state: { ...none, failed: 1 } },
    });
    await getButton(wrapper, "再試行").trigger("click");
    expect(wrapper.emitted("retry")).toHaveLength(1);
  });

  it("不明は［確認］で商品を示し、チェックし直すよう促し、閉じたら確認したものとする", async () => {
    const wrapper = mount(SyncStatus, {
      attachTo: document.body,
      props: { state: { ...none, unknown: [unknownRecord] } },
    });
    await getButton(wrapper, "確認").trigger("click");
    expect(wrapper.get(".unreflected-item").text()).toBe(
      "牛乳『11月23日（月）』 チェックし直してください",
    );
    await wrapper
      .get("dialog[open] button[aria-label='閉じる']")
      .trigger("click");
    expect(wrapper.emitted("acknowledge")).toEqual([[[unknownRecord]]]);
  });
});

describe("未送信の表示（ui.md 6.1・S-10）", () => {
  it("送れていないチェックの行に「未送信」を出す", () => {
    const wrapper = mount(ShoppingScreen, {
      props: {
        state: {
          type: "ready",
          list: { name: "L", storeId: storeId("s"), status: "active" },
          closedOn: null,
          items: [milk, { ...milk, id: itemId("i2"), name: "卵" }],
        },
        storeName: "スーパー",
        members: [{ uid: uid("a"), nickname: "太郎" }],
        viewerUid: uid("a"),
        viewKey: "self",
        unsentIds: new Set([itemId("i1")]),
      },
    });
    expect(wrapper.findAll(".body").map((b) => b.text())).toEqual([
      "牛乳未送信",
      "卵",
    ]);
  });

  it("保存されていないリストは、オフラインでは開けないことを示す", () => {
    const wrapper = mount(ShoppingScreen, {
      props: {
        state: { type: "unsaved" },
        storeName: null,
        members: [],
        viewerUid: uid("a"),
        viewKey: "self",
      },
    });
    expect(wrapper.get(".unavailable-text").text()).toBe(
      "オフラインのため開けません",
    );
    expect(getButton(wrapper, "再読み込み").exists()).toBe(true);
  });

  it("一覧のカードに「未送信あり」を出す", () => {
    const card = (unsent: boolean) =>
      mount(ListCard, {
        props: {
          name: "L",
          storeName: "スーパー",
          iconKey: null,
          progress: undefined,
          unsent,
        },
      });
    expect(card(true).text()).toContain("未送信あり");
    expect(card(false).text()).not.toContain("未送信あり");
  });
});

describe("オフラインの入力欄と編集シート（ui.md 6.2）", () => {
  it("入力欄と↑を灰色にし、押すと理由を出し、追加しない", async () => {
    const wrapper = mount(QuickAddBar, {
      props: {
        text: "納豆",
        "onUpdate:text": () => undefined,
        storeId: storeId("s1"),
        storeName: "スーパー",
        staples: [{ storeId: storeId("s1"), name: "牛乳", usualQty: 2 }],
        items: [],
        unavailableReason: OFFLINE,
      },
    });
    const input = wrapper.get("input");
    expect(input.attributes("aria-disabled")).toBe("true");
    expect(input.attributes("readonly")).toBeDefined();
    await input.trigger("focus");
    expect(wrapper.find("[aria-label='スーパーの定番']").exists()).toBe(false);
    await input.trigger("click");
    expect(currentToast.value?.message).toBe(OFFLINE);
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("add")).toBeUndefined();
  });

  it("保存・削除を灰色にし、入力欄の Enter でも保存しない", async () => {
    const wrapper = mount(ItemEditSheet, {
      attachTo: document.body,
      props: {
        open: true,
        item: milk,
        items: [milk],
        members: [{ uid: uid("a"), nickname: "太郎" }],
        viewerUid: uid("a"),
        unavailableReason: OFFLINE,
      },
    });
    for (const text of ["保存", "商品を削除"])
      expect(getButton(wrapper, text).attributes("aria-disabled")).toBe("true");
    await wrapper.get("input").setValue("豆乳");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("save")).toBeUndefined();
    expect(currentToast.value?.message).toBe(OFFLINE);
    await getButton(wrapper, "商品を削除").trigger("click");
    expect(wrapper.find("[aria-label='削除の確認']").exists()).toBe(false);
  });
});
