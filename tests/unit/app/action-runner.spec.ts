import { createPinia, setActivePinia } from "pinia";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { effectScope } from "vue";
import { useActionRunner } from "@/app/providers/action-runner";
import { useSessionStore } from "@/app/providers/session";
import type { GroupId } from "@/features/groups/domain/group-id";
import { currentToast, dismissToast } from "@/shared/components/toast";
import { err, ok } from "@/shared/utils/result";

type Failure = { readonly code: "known" | "unknown" };

const messages = { done: "保存しました", failed: "保存できませんでした" };

function runner() {
  const scope = effectScope();
  const result = scope.run(() =>
    useActionRunner<Failure>((error) =>
      error.code === "known" ? "理由" : undefined,
    ),
  );
  if (!result) throw new Error("composable を作れなかった");
  return result;
}

beforeAll(() => {
  document.documentElement.style.setProperty("--dur-toast", "3200ms");
});

beforeEach(() => {
  setActivePinia(createPinia());
  useSessionStore().membership = { type: "member", groupId: "g1" as GroupId };
  const toast = currentToast.value;
  if (toast) dismissToast(toast.id);
});

describe("useActionRunner", () => {
  it("成立したら所属中のグループで呼んだ値を返し、完了を知らせる", async () => {
    const { run } = runner();
    const calls: GroupId[] = [];
    const done = await run((groupId) => {
      calls.push(groupId);
      return Promise.resolve(ok(7));
    }, messages);
    expect(done).toEqual({ value: 7 });
    expect(calls).toEqual(["g1"]);
    expect(currentToast.value?.message).toBe("保存しました");
  });

  it("拒否されたら理由を知らせる", async () => {
    const { run } = runner();
    expect(
      await run(() => Promise.resolve(err({ code: "known" })), messages),
    ).toBeUndefined();
    expect(currentToast.value?.message).toBe("理由");
  });

  it("拒否の理由がなければ失敗を知らせる", async () => {
    const { run } = runner();
    await run(() => Promise.resolve(err({ code: "unknown" })), messages);
    expect(currentToast.value?.message).toBe("保存できませんでした");
  });

  it("呼び出し側が扱った拒否は知らせない", async () => {
    const { run } = runner();
    await run(
      () => Promise.resolve(err({ code: "known" })),
      messages,
      () => true,
    );
    expect(currentToast.value).toBeNull();
  });

  it("投げられたら失敗を知らせ、処理中を解く", async () => {
    const { run, busy } = runner();
    await run(() => Promise.reject(new Error("network")), messages);
    expect(currentToast.value?.message).toBe("保存できませんでした");
    expect(busy.value).toBe(false);
  });

  it("処理中は呼ばない", async () => {
    const { run, busy } = runner();
    let calls = 0;
    const operation = () => {
      calls++;
      return new Promise<never>(() => undefined);
    };
    void run(operation, messages);
    expect(busy.value).toBe(true);
    expect(await run(operation, messages)).toBeUndefined();
    expect(calls).toBe(1);
  });

  it("所属していないときは呼ばない", async () => {
    useSessionStore().membership = { type: "none" };
    let calls = 0;
    const operation = () => {
      calls++;
      return Promise.resolve(ok(7));
    };
    expect(await runner().run(operation, messages)).toBeUndefined();
    expect(calls).toBe(0);
  });
});
