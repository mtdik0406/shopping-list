// S-33 グループ削除・S-34 アカウント削除の画面（FR-008・009）。
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import AccountDeleteScreen from "@/features/groups/components/AccountDeleteScreen.vue";
import GroupDeleteScreen from "@/features/groups/components/GroupDeleteScreen.vue";
import { getButton } from "../../../get-button";
import { getByLabel, getRegion } from "../../../get-by-label";

const contents = { lists: 3, staples: 2, stores: 1 };

describe("S-33 グループ削除", () => {
  it("削除されるものを件数とともに示す", () => {
    const wrapper = mount(GroupDeleteScreen, {
      props: { state: "confirm", contents },
    });
    const region = getRegion(wrapper, "削除されるもの");
    expect(region.findAll("li").map((li) => li.text())).toEqual([
      "リスト 3件（履歴を含む）",
      "定番 2件・購入先 1件",
      "メンバー・招待",
    ]);
  });

  it("元に戻せないことを確認するまで、削除できない", async () => {
    const wrapper = mount(GroupDeleteScreen, {
      props: { state: "confirm", contents },
    });
    const button = getButton(wrapper, "グループを削除");
    expect(button.attributes("aria-disabled")).toBe("true");
    await button.trigger("click");
    expect(wrapper.emitted("delete")).toBeUndefined();

    await getByLabel(wrapper, "元に戻せないことを確認").setValue(true);
    expect(button.attributes("aria-disabled")).toBeUndefined();
    await button.trigger("click");
    expect(wrapper.emitted("delete")).toHaveLength(1);
  });

  it("確認しても、オフラインなら削除できない", async () => {
    const wrapper = mount(GroupDeleteScreen, {
      props: {
        state: "confirm",
        contents,
        unavailableReason: "オフラインのため使えません",
      },
    });
    await getByLabel(wrapper, "元に戻せないことを確認").setValue(true);
    await getButton(wrapper, "グループを削除").trigger("click");
    expect(wrapper.emitted("delete")).toBeUndefined();
  });

  it("削除の途中は、成功を示さずに削除中と示す", () => {
    const wrapper = mount(GroupDeleteScreen, {
      props: { state: "deleting", contents: undefined },
    });
    expect(wrapper.get("[role=status]").text()).toBe("削除しています");
    expect(wrapper.findAll("button")).toHaveLength(0);
  });

  it("続きを消せなければ、そのことを示し、続きを削除できる", async () => {
    const wrapper = mount(GroupDeleteScreen, {
      props: { state: "failed", contents: undefined },
    });
    expect(wrapper.get("[role=status]").text()).toBe(
      "削除を終えられませんでした",
    );
    await getButton(wrapper, "続きを削除").trigger("click");
    expect(wrapper.emitted("retry")).toHaveLength(1);
  });
});

describe("S-34 アカウント削除", () => {
  it("管理者には、先にグループの削除が要ることを示し、グループの削除へ進める", async () => {
    const wrapper = mount(AccountDeleteScreen, {
      props: { prerequisite: "delete-group", deleting: false },
    });
    expect(wrapper.text()).toContain("先にグループの削除が必要です");
    const remove = getButton(wrapper, "アカウントを削除");
    expect(remove.attributes("aria-disabled")).toBe("true");
    await remove.trigger("click");
    expect(wrapper.emitted("delete")).toBeUndefined();
    await getButton(wrapper, "グループを削除").trigger("click");
    expect(wrapper.emitted("deleteGroup")).toHaveLength(1);
  });

  it("一般メンバーには、先に抜けることが要ると示し、抜ける画面へ進める", async () => {
    const wrapper = mount(AccountDeleteScreen, {
      props: { prerequisite: "leave-group", deleting: false },
    });
    expect(wrapper.text()).toContain("先にグループから抜ける必要があります");
    expect(
      getButton(wrapper, "アカウントを削除").attributes("aria-disabled"),
    ).toBe("true");
    await getButton(wrapper, "グループから抜ける").trigger("click");
    expect(wrapper.emitted("leaveGroup")).toHaveLength(1);
  });

  it("所属がなければ、削除できる", async () => {
    const wrapper = mount(AccountDeleteScreen, {
      props: { prerequisite: "none", deleting: false },
    });
    expect(wrapper.text()).not.toContain("先に");
    await getButton(wrapper, "アカウントを削除").trigger("click");
    expect(wrapper.emitted("delete")).toHaveLength(1);
  });

  it("削除の途中は、削除中と示す", () => {
    const wrapper = mount(AccountDeleteScreen, {
      props: { prerequisite: "none", deleting: true },
    });
    expect(wrapper.get("[role=status]").text()).toBe("削除しています");
    expect(
      wrapper.findAll("button").some((b) => b.text() === "アカウントを削除"),
    ).toBe(false);
  });
});
