import { describe, expect, it } from "vitest";
import { nameTooLongMessage } from "@/shared/components/name-error";

describe("nameTooLongMessage", () => {
  it("上限と今の文字数を示す", () => {
    expect(nameTooLongMessage({ max: 100, length: 101 })).toBe(
      "100文字以内（いま101文字）",
    );
  });
});
