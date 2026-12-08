import { describe, expect, it } from "vitest";
import type {
  AuthGateway,
  UserRegistry,
} from "@/features/auth/application/auth-gateway";
import {
  deleteAccount,
  stepAfterReauthentication,
} from "@/features/auth/application/delete-account";
import type { UserUid } from "@/features/groups/domain/user-uid";

const uid = "u1" as UserUid;

/** 利用者の文書と Authentication のアカウントの有無を持つ偽物。失敗させる操作を選べる。 */
function backend({ removeFails = false, deleteUserFails = false } = {}) {
  const state = { registered: new Set([uid]), account: true };
  const unused = () => Promise.reject(new Error("使わない"));
  const auth: AuthGateway = {
    currentState: unused,
    signInWithGoogle: unused,
    signOut: unused,
    reauthenticate: unused,
    takeReauthentication: () => "none",
    deleteCurrentUser: () => {
      if (deleteUserFails)
        return Promise.reject(new Error("auth/requires-recent-login"));
      // 利用者の文書を先に消していなければ、順序の誤り。
      if (state.registered.has(uid))
        return Promise.reject(new Error("利用者の文書が残っている"));
      state.account = false;
      return Promise.resolve();
    },
  };
  const users: UserRegistry = {
    register: (u) => {
      state.registered.add(u);
      return Promise.resolve();
    },
    remove: (u) => {
      if (removeFails) return Promise.reject(new Error("permission-denied"));
      state.registered.delete(u);
      return Promise.resolve();
    },
  };
  return { auth, users, state };
}

describe("アカウントの削除（FR-009、ADR 0021）", () => {
  it("利用者の文書を消してから、Authentication のアカウントを消す", async () => {
    const { auth, users, state } = backend();
    await deleteAccount(auth, users, uid);
    expect(state).toEqual({ registered: new Set(), account: false });
  });

  it("利用者の文書を消せなければ、何も消さない", async () => {
    const { auth, users, state } = backend({ removeFails: true });
    await expect(deleteAccount(auth, users, uid)).rejects.toThrow();
    expect(state).toEqual({ registered: new Set([uid]), account: true });
  });

  it("Authentication のアカウントを消せなければ、利用者を登録し直して起動したときの状態に戻す", async () => {
    const { auth, users, state } = backend({ deleteUserFails: true });
    await expect(deleteAccount(auth, users, uid)).rejects.toThrow();
    expect(state).toEqual({ registered: new Set([uid]), account: true });
  });
});

describe("ログインし直して戻ったとき", () => {
  it.each([
    ["succeeded", "delete"],
    ["failed", "notify-failed"],
    ["none", "none"],
  ] as const)("%s なら %s", (result, step) => {
    expect(stepAfterReauthentication(result)).toBe(step);
  });
});
