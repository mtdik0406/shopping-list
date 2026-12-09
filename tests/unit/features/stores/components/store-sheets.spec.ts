import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { getButton } from "../../../get-button";
import { storeId } from "../../../ids";
import StoreEditSheet from "@/features/stores/components/StoreEditSheet.vue";
import StoreListScreen from "@/features/stores/components/StoreListScreen.vue";
import type { StoreName, StoreOption } from "@/features/stores/domain/store";
import { STORE_ICONS, storeIconOf } from "@/shared/components/store-icons";
import { currentToast, dismissToast } from "@/shared/components/toast";

afterEach(() => {
  document.body.innerHTML = "";
  if (currentToast.value) dismissToast(currentToast.value.id);
});

const stores: StoreOption[] = [
  { id: storeId("s1"), name: "スーパー" as StoreName, iconKey: "cart" },
  { id: storeId("s2"), name: "ドラッグストア" as StoreName, iconKey: null },
];

function editSheet(editing: StoreOption | null, inUse = false) {
  return mount(StoreEditSheet, {
    attachTo: document.body,
    props: { open: true, stores, editing, inUse },
  });
}

function pressedIcons(wrapper: ReturnType<typeof editSheet>) {
  return wrapper
    .findAll('[aria-label="アイコン"] button[aria-pressed="true"]')
    .map((b) => b.attributes("aria-label"));
}

describe("S-22 購入先の追加・編集のシート", () => {
  it("追加は名前が空で、未設定のアイコン（お店）を選んだ状態から始める", async () => {
    const wrapper = editSheet(null);
    expect(wrapper.get("h2").text()).toBe("購入先を追加");
    expect(wrapper.findAll('[aria-label="アイコン"] button')).toHaveLength(12);
    expect(pressedIcons(wrapper)).toEqual(["お店"]);
    expect(wrapper.text()).not.toContain("購入先を削除");

    const submit = wrapper.get('button[type="submit"]');
    expect(submit.text()).toBe("追加");
    expect(submit.attributes("aria-disabled")).toBe("true");
    await submit.trigger("click");
    expect(currentToast.value?.message).toBe("名前を入れてください");

    await wrapper.get("input").setValue(" ホームセンター ");
    await wrapper.get('[aria-label="工具"]').trigger("click");
    expect(pressedIcons(wrapper)).toEqual(["工具"]);
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("save")).toEqual([
      [{ name: " ホームセンター ", iconKey: "tool" }],
    ]);
  });

  it("前後の空白を除いて同じ名前なら知らせ、保存しない（FR-011）", async () => {
    const wrapper = editSheet(null);
    await wrapper.get("input").setValue("　スーパー ");
    expect(wrapper.get(".text-field-error").text()).toBe(
      "同じ名前の購入先があります",
    );
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("save")).toBeUndefined();
  });

  it("名前が50文字を超えると知らせる", async () => {
    const wrapper = editSheet(null);
    await wrapper.get("input").setValue("あ".repeat(51));
    expect(wrapper.get(".text-field-error").text()).toBe("名前は50文字以内");
  });

  it("編集は今の名前とアイコンから始め、同じ名前のままアイコンだけを変えられる", async () => {
    const wrapper = editSheet(stores[0] ?? null);
    expect(wrapper.get("h2").text()).toBe("購入先を編集");
    expect(wrapper.get<HTMLInputElement>("input").element.value).toBe(
      "スーパー",
    );
    expect(pressedIcons(wrapper)).toEqual(["カート"]);

    await wrapper.get('[aria-label="魚"]').trigger("click");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("save")).toEqual([
      [{ name: "スーパー", iconKey: "fish" }],
    ]);
  });

  it("未使用なら、確認してから削除を求める", async () => {
    const wrapper = editSheet(stores[1] ?? null);
    const remove = wrapper
      .findAll("button")
      .find((b) => b.text() === "購入先を削除");
    expect(remove?.attributes("aria-disabled")).toBeUndefined();
    await remove?.trigger("click");

    const dialog = wrapper.get(".confirm-dialog");
    expect(dialog.get("h2").text()).toBe("『ドラッグストア』を削除しますか");
    expect(wrapper.emitted("delete")).toBeUndefined();
    await dialog
      .findAll("button")
      .find((b) => b.text() === "削除する")
      ?.trigger("click");
    expect(wrapper.emitted("delete")).toEqual([["s2"]]);
  });

  it("使用中なら、削除を押すと理由を出し、確認を開かない（FR-012）", async () => {
    const wrapper = editSheet(stores[0] ?? null, true);
    const remove = wrapper
      .findAll("button")
      .find((b) => b.text() === "購入先を削除");
    expect(remove?.attributes("aria-disabled")).toBe("true");
    await remove?.trigger("click");
    expect(currentToast.value?.message).toBe("使用中のため削除できません");
    expect(wrapper.get(".confirm-dialog").attributes("open")).toBeUndefined();
  });
});

describe("S-22 購入先のシートの処理中", () => {
  it("保存・削除の処理中は、ボタンを押しても何もせず理由を出す", async () => {
    const wrapper = mount(StoreEditSheet, {
      attachTo: document.body,
      props: { open: true, stores, editing: stores[1] ?? null, busy: true },
    });
    const buttons = () =>
      ["保存", "購入先を削除"].map((label) =>
        wrapper.findAll("button").find((b) => b.text() === label),
      );
    for (const button of buttons()) {
      expect(button?.attributes("aria-disabled")).toBe("true");
      await button?.trigger("click");
      expect(currentToast.value?.message).toBe("処理中です");
    }
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("save")).toBeUndefined();
    expect(wrapper.get(".confirm-dialog").attributes("open")).toBeUndefined();

    await wrapper.setProps({ busy: false });
    expect(buttons()[0]?.attributes("aria-disabled")).toBeUndefined();
  });
});

describe("S-22 購入先のシートのオフライン", () => {
  const OFFLINE = "オフラインのため使えません";

  function offlineSheet() {
    return mount(StoreEditSheet, {
      attachTo: document.body,
      props: {
        open: true,
        stores,
        editing: stores[1] ?? null,
        unavailableReason: OFFLINE,
      },
    });
  }

  it("保存を押すと理由を出し、保存しない", async () => {
    const wrapper = offlineSheet();
    const save = getButton(wrapper, "保存");
    expect(save.attributes("aria-disabled")).toBe("true");
    await save.trigger("click");
    expect(currentToast.value?.message).toBe(OFFLINE);
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("save")).toBeUndefined();
  });

  it("削除を押すと理由を出し、確認を開かない", async () => {
    const wrapper = offlineSheet();
    const remove = getButton(wrapper, "購入先を削除");
    expect(remove.attributes("aria-disabled")).toBe("true");
    await remove.trigger("click");
    expect(currentToast.value?.message).toBe(OFFLINE);
    expect(wrapper.get(".confirm-dialog").attributes("open")).toBeUndefined();
  });

  it("確認を開いた後にオフラインになると、削除せず理由を出す", async () => {
    const wrapper = editSheet(stores[1] ?? null);
    await getButton(wrapper, "購入先を削除").trigger("click");
    await wrapper.setProps({ unavailableReason: OFFLINE });
    await getButton(wrapper.get(".confirm-dialog"), "削除する").trigger(
      "click",
    );
    expect(wrapper.emitted("delete")).toBeUndefined();
    expect(currentToast.value?.message).toBe(OFFLINE);
  });
});

describe("購入先のアイコン", () => {
  it("12種にない値は、Object のプロパティ名でも「お店」にする", () => {
    for (const key of ["constructor", "toString", "unknown", null])
      expect(storeIconOf(key)).toBe(STORE_ICONS.store);
    expect(storeIconOf("cart")).toBe(STORE_ICONS.cart);
  });
});

describe("S-22 購入先の一覧", () => {
  function screen(
    props: Partial<InstanceType<typeof StoreListScreen>["$props"]>,
  ) {
    return mount(StoreListScreen, {
      props: {
        stores,
        referencedIds: new Set([storeId("s1")]),
        failed: false,
        ...props,
      },
      global: { stubs: { Teleport: true } },
    });
  }

  it("行はアイコン・名前・使用中／未使用で、押すと編集を求める", async () => {
    const wrapper = screen({});
    const rows = wrapper.findAll("button.row");
    expect(
      rows.map((r) => [r.get(".row-name").text(), r.get(".row-usage").text()]),
    ).toEqual([
      ["スーパー", "使用中"],
      ["ドラッグストア", "未使用"],
    ]);
    expect(rows[1]?.get('[role="img"]').attributes("aria-label")).toBe("お店");
    await rows[1]?.trigger("click");
    expect(wrapper.emitted("edit")).toEqual([[stores[1]]]);

    await wrapper.get("button.add").trigger("click");
    expect(wrapper.emitted("add")).toHaveLength(1);
  });

  it("参照を読み込むまでは、使用中／未使用を出さない", () => {
    const wrapper = screen({ referencedIds: undefined });
    expect(wrapper.findAll(".row-usage")).toHaveLength(0);
  });

  it("購入先がなければ「購入先なし」を出す", () => {
    expect(screen({ stores: [] }).text()).toContain("購入先なし");
  });

  it("読み込めなければ［再読み込み］を出し、追加できない", async () => {
    const wrapper = screen({ stores: undefined, failed: true });
    expect(wrapper.text()).toContain("読み込めませんでした");
    await wrapper.get("button.add").trigger("click");
    expect(wrapper.emitted("add")).toBeUndefined();
  });

  it("オフラインでは追加を開かず、理由を出す", async () => {
    const wrapper = screen({ unavailableReason: "オフラインのため使えません" });
    const add = wrapper.get("button.add");
    expect(add.attributes("aria-disabled")).toBe("true");
    await add.trigger("click");
    expect(wrapper.emitted("add")).toBeUndefined();
    expect(currentToast.value?.message).toBe("オフラインのため使えません");
  });
});
