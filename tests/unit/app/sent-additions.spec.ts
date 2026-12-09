import { describe, expect, it } from "vitest";
import { nextTick, ref } from "vue";
import { itemId, uid } from "../domain/ids";
import { useSentAdditions } from "@/app/composables/sent-additions";
import type { ListItem } from "@/features/shopping-lists/domain/item";

function item(name: string): ListItem {
  return {
    id: itemId(name),
    name,
    quantity: 1,
    assigneeUid: uid("a"),
    purchased: false,
    createdAt: null,
    lastOpId: "a:op",
  };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setUp() {
  const items = ref<readonly ListItem[] | undefined>([]);
  const sent = useSentAdditions(items);
  const has = (key: string) => sent.keys.value.has(key);
  return { items, sent, has };
}

describe("追加を送った名前（ui.md S-12 定番の候補）", () => {
  it("確定を待つ間は持ち、失敗したら外す", async () => {
    const { sent, has } = setUp();
    const write = deferred<{ ok: boolean }>();
    const tracked = sent.track(" Tofu ", write.promise);
    expect(has("tofu")).toBe(true);
    write.resolve({ ok: false });
    await tracked;
    expect(has("tofu")).toBe(false);
  });

  it("送れずに例外になったら外す", async () => {
    const { sent, has } = setUp();
    const write = deferred<{ ok: boolean }>();
    const tracked = sent.track("牛乳", write.promise);
    write.reject(new Error("unavailable"));
    await expect(tracked).rejects.toThrow();
    expect(has("牛乳")).toBe(false);
  });

  it("確定した後は、一覧に届くまで持つ", async () => {
    const { items, sent, has } = setUp();
    await sent.track("牛乳", Promise.resolve({ ok: true }));
    expect(has("牛乳")).toBe(true);
    items.value = [item("牛乳")];
    await nextTick();
    expect(has("牛乳")).toBe(false);
  });

  it("確定した後の一覧に商品がなくても外す（取り消し・相手の削除と一度に届いたとき）", async () => {
    const { items, sent, has } = setUp();
    await sent.track("牛乳", Promise.resolve({ ok: true }));
    items.value = [];
    await nextTick();
    expect(has("牛乳")).toBe(false);
  });

  it("確定を待つ間に一覧が変わっても、届いていなければ持つ", async () => {
    const { items, sent, has } = setUp();
    const write = deferred<{ ok: boolean }>();
    void sent.track("牛乳", write.promise);
    items.value = [item("納豆")];
    await nextTick();
    expect(has("牛乳")).toBe(true);
  });

  it("取り消したら、一覧を待たずに外す", async () => {
    const { sent, has } = setUp();
    await sent.track("牛乳", Promise.resolve({ ok: true }));
    sent.forget("牛乳");
    expect(has("牛乳")).toBe(false);
  });
});
