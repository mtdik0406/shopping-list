import { mount } from "@vue/test-utils";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { nextTick } from "vue";
import BottomSheet from "@/shared/components/BottomSheet.vue";
import ConfirmDialog from "@/shared/components/ConfirmDialog.vue";

// jsdom は showModal() を持たない。開閉の配線だけをここで確かめ、ブラウザでの振る舞いは画面で確かめる。
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

afterEach(() => {
  document.body.innerHTML = "";
});

function mountConfirm() {
  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  const wrapper = mount(ConfirmDialog, {
    attachTo: document.body,
    props: {
      open: false,
      title: "買い物を終えますか",
      message: "履歴に移り、変更できなくなります。",
      confirmLabel: "買い物を終える",
      "onUpdate:open": (value: boolean) => wrapper.setProps({ open: value }),
    },
  });
  return { wrapper, opener };
}

describe("ConfirmDialog", () => {
  it("open で開き、題と1文で名付ける", async () => {
    const { wrapper } = mountConfirm();
    const dialog = wrapper.get("dialog");
    expect(dialog.element.open).toBe(false);

    await wrapper.setProps({ open: true });

    expect(dialog.element.open).toBe(true);
    expect(document.activeElement).toBe(dialog.element);
    const labelledBy = dialog.attributes("aria-labelledby") ?? "";
    const describedBy = dialog.attributes("aria-describedby") ?? "";
    expect(wrapper.get(`[id="${labelledBy}"]`).text()).toBe(
      "買い物を終えますか",
    );
    expect(wrapper.get(`[id="${describedBy}"]`).text()).toBe(
      "履歴に移り、変更できなくなります。",
    );
  });

  it("確定すると confirm を出して閉じ、呼び出し元へフォーカスを戻す", async () => {
    const { wrapper, opener } = mountConfirm();
    await wrapper.setProps({ open: true });

    await wrapper.findAll("button")[0]?.trigger("click");
    await nextTick();

    expect(wrapper.emitted("confirm")).toHaveLength(1);
    expect(wrapper.props("open")).toBe(false);
    expect(wrapper.get("dialog").element.open).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it("押してもフォーカスが移らないブラウザでも、押したボタンへフォーカスを戻す", async () => {
    const { wrapper, opener } = mountConfirm();
    opener.blur();
    opener.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    await wrapper.setProps({ open: true });

    await wrapper.findAll("button")[1]?.trigger("click");
    await nextTick();

    expect(document.activeElement).toBe(opener);
  });

  it("キャンセルでは confirm を出さずに閉じる", async () => {
    const { wrapper } = mountConfirm();
    await wrapper.setProps({ open: true });

    const cancel = wrapper.findAll("button")[1];
    expect(cancel?.text()).toBe("キャンセル");
    await cancel?.trigger("click");

    expect(wrapper.emitted("confirm")).toBeUndefined();
    expect(wrapper.props("open")).toBe(false);
  });

  it("Esc などでブラウザが閉じたら、open を false にする", async () => {
    const { wrapper } = mountConfirm();
    await wrapper.setProps({ open: true });

    wrapper.get("dialog").element.close();
    await nextTick();

    expect(wrapper.props("open")).toBe(false);
  });

  it("開いている間は、トーストをダイアログの中に出す", async () => {
    const { wrapper } = mountConfirm();
    await wrapper.setProps({ open: true });

    const dialog = wrapper.get("dialog");
    expect(dialog.find('[role="status"]').exists()).toBe(true);

    await wrapper.findAll("button")[1]?.trigger("click");
    await nextTick();

    expect(dialog.find('[role="status"]').exists()).toBe(false);
  });
});

describe("BottomSheet", () => {
  it("閉じるボタンで閉じる", async () => {
    const wrapper = mount(BottomSheet, {
      attachTo: document.body,
      props: {
        open: true,
        title: "リストを作成",
        "onUpdate:open": (value: boolean) => wrapper.setProps({ open: value }),
      },
      slots: { default: "<p>中身</p>" },
    });
    const dialog = wrapper.get("dialog");
    expect(dialog.element.open).toBe(true);
    expect(wrapper.text()).toContain("中身");

    await wrapper.get('button[aria-label="閉じる"]').trigger("click");

    expect(wrapper.props("open")).toBe(false);
    expect(dialog.element.open).toBe(false);
  });

  it("トーストは、シートの下部の操作を隠さないよう画面の上に出す", async () => {
    const wrapper = mount(BottomSheet, {
      attachTo: document.body,
      props: { open: false, title: "購入先を選ぶ" },
    });
    await wrapper.setProps({ open: true });

    const region = wrapper.get('dialog [role="status"]');
    expect(region.classes()).toContain("toast-region-top");
  });
});
