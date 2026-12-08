import { describe, expect, it, vi } from "vitest";
import type {
  AuthGateway,
  UserRegistry,
} from "@/features/auth/application/auth-gateway";
import { deleteAccount } from "@/features/auth/application/delete-account";
import type { UserUid } from "@/features/groups/domain/user-uid";

const uid = "u1" as UserUid;

function gateways(remove: () => Promise<void>) {
  const calls: string[] = [];
  const auth = {
    currentState: vi.fn(),
    signInWithGoogle: vi.fn(),
    signOut: vi.fn(),
    reauthenticate: vi.fn(),
    takeReauthentication: vi.fn(),
    deleteCurrentUser: vi.fn(() => {
      calls.push("auth");
      return Promise.resolve();
    }),
  } satisfies AuthGateway;
  const users = {
    register: vi.fn(),
    remove: vi.fn(async () => {
      await remove();
      calls.push("users");
    }),
  } satisfies UserRegistry;
  return { auth, users, calls };
}

describe("アカウントの削除（FR-009、ADR 0021）", () => {
  it("利用者の文書を消してから、Authentication のアカウントを消す", async () => {
    const { auth, users, calls } = gateways(() => Promise.resolve());
    await deleteAccount(auth, users, uid);
    expect(users.remove).toHaveBeenCalledWith(uid);
    expect(calls).toEqual(["users", "auth"]);
  });

  it("利用者の文書を消せなければ、Authentication のアカウントは消さない", async () => {
    const { auth, users } = gateways(() =>
      Promise.reject(new Error("permission-denied")),
    );
    await expect(deleteAccount(auth, users, uid)).rejects.toThrow();
    expect(auth.deleteCurrentUser).not.toHaveBeenCalled();
  });
});
