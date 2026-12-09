import { withScreenToast } from "../../../../.storybook/decorators";
import preview from "../../../../.storybook/preview";
import InvitationPanel from "./InvitationPanel.vue";
import type { InvitationId, InviteeEmail } from "../domain/invitation";

const meta = preview.meta({
  title: "招待/InvitationPanel",
  component: InvitationPanel,
  decorators: [withScreenToast],
  args: {
    panel: { type: "can-invite", eraseExpired: null },
    ownEmail: "me@example.com",
  },
});

/** 自分のアドレスや長すぎるアドレスは、入力欄の下に理由を出す。 */
export const CanInvite = meta.story();

/** 取り消しは確認してから行う。 */
export const Active = meta.story({
  args: {
    panel: {
      type: "active",
      id: "invitation-1" as InvitationId,
      inviteeEmail: "partner@example.com" as InviteeEmail,
      expiresAt: new Date(2026, 11, 10, 18, 30),
    },
  },
});
