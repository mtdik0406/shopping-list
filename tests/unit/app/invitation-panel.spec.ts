import { mount } from "@vue/test-utils";
import { beforeAll, describe, expect, it } from "vitest";
import InvitationPanel from "@/features/invitations/components/InvitationPanel.vue";
import type {
  InvitationId,
  InviteeEmail,
} from "@/features/invitations/domain/invitation";

const active = (id: string) => ({
  type: "active" as const,
  id: id as InvitationId,
  inviteeEmail: "b@example.com" as InviteeEmail,
  expiresAt: new Date(2026, 10, 24, 14, 30),
});

// jsdom は showModal() を持たない。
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

describe("S-31 の招待の欄", () => {
  it("有効な招待の宛先と期限を示す", () => {
    const wrapper = mount(InvitationPanel, {
      props: { panel: active("i1"), ownEmail: null },
    });
    expect(wrapper.text()).toContain("b@example.com");
    expect(wrapper.text()).toContain("11月24日（火）14:30まで有効");
  });

  it("確認中に招待が変わっても、確認を開いたときの招待だけを取り消す（AC-03 の補足4）", async () => {
    const wrapper = mount(InvitationPanel, {
      props: { panel: active("i1"), ownEmail: null },
      attachTo: document.body,
    });
    const revoke = wrapper.findAll("button").find((b) => b.text() === "取消");
    await revoke?.trigger("click");
    await wrapper.setProps({ panel: active("i2") });
    const confirm = wrapper
      .findAll("button")
      .find((b) => b.text() === "取り消す");
    await confirm?.trigger("click");
    expect(wrapper.emitted("revoke")).toEqual([["i1"]]);
    wrapper.unmount();
  });
});
