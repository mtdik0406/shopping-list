import { describe, expect, it } from "vitest";
import { invitationMailto } from "@/features/invitations/components/invitation-mail";

describe("invitationMailto", () => {
  const mail = new URL(
    invitationMailto(
      "b+1@example.com",
      "https://app.example/join/g1/i1",
      new Date(2026, 10, 25, 14, 30),
    ),
  );
  const params = new URLSearchParams(mail.search);

  it("宛先を mailto の宛先にする", () => {
    expect(mail.protocol).toBe("mailto:");
    expect(decodeURIComponent(mail.pathname)).toBe("b+1@example.com");
  });

  it("件名を入れる", () => {
    expect(params.get("subject")).toBe("買い物リストへの招待");
  });

  it("本文に期限と招待のリンクを入れる", () => {
    expect(params.get("body")).toBe(
      "次のリンクから参加してください（11月25日（水）14:30まで）\nhttps://app.example/join/g1/i1",
    );
  });
});
