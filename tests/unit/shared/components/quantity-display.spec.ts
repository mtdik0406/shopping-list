import { describe, expect, it } from "vitest";
import { showsQuantity } from "@/shared/components/quantity-display";

describe("showsQuantity", () => {
  it("2以上だけ示し、1は示さない", () => {
    expect(showsQuantity(1)).toBe(false);
    expect(showsQuantity(2)).toBe(true);
  });
});
