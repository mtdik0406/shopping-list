import { FirebaseError } from "firebase/app";
import { describe, expect, it } from "vitest";
import { toObserveError } from "@/shared/firebase/observe-error";

const firestoreError = (code: string) => new FirebaseError(code, code);

describe("toObserveError", () => {
  it("読む権限がない拒否は no-access にする", () => {
    expect(toObserveError(firestoreError("permission-denied"))).toEqual({
      code: "no-access",
    });
  });

  it("ほかの失敗は、元の失敗を添えて other にする", () => {
    const error = firestoreError("unavailable");
    expect(toObserveError(error)).toEqual({ code: "other", cause: error });
  });
});
