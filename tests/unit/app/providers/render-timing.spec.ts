import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Ref, ref } from "vue";
import { itemId, uid } from "../../ids";
import type { ScreenState } from "@/features/shopping-lists/components/ShoppingScreen.vue";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import type { ListId } from "@/features/shopping-lists/domain/list";

let saved = true;
vi.mock("@/app/providers/prefetch", () => ({ isSavedList: () => saved }));

const viewer = uid("a");
const listA = "listA" as ListId;
const milk = itemId("milk");

const ready = (purchased: boolean) =>
  ({
    type: "ready",
    list: {},
    closedOn: null,
    items: [
      { id: milk, purchased },
      { id: itemId("egg"), purchased: false },
    ],
  }) as unknown as ScreenState;

const purchasedOf = (state: ScreenState) =>
  state.type === "ready"
    ? state.items.find((item: ListItem) => item.id === milk)?.purchased
    : undefined;

let timing: typeof import("@/app/providers/render-timing");
let button: HTMLButtonElement;
let icon: HTMLSpanElement;
let onClick: () => void;

beforeEach(async () => {
  saved = true;
  localStorage.clear();
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "performance",
      "requestAnimationFrame",
    ],
  });
  vi.resetModules();
  timing = await import("@/app/providers/render-timing");
  timing.installRenderTiming();
  button = document.createElement("button");
  icon = document.createElement("span");
  button.append(icon);
  document.body.append(button);
  onClick = () => undefined;
  button.addEventListener("click", () => {
    onClick();
  });
});

afterEach(() => {
  button.remove();
  vi.useRealTimers();
});

const samples = () => timing.useRenderTiming().current.value.samples;

async function check(screen: Ref<ScreenState>, press: () => unknown) {
  onClick = () => {
    timing.measureCheck(listA, milk, !purchasedOf(screen.value), screen);
  };
  await press();
}

describe("購入チェックの計測", () => {
  it("click が祖先で起きても、pointerdown の時刻から画面を描くまでを記録する", async () => {
    const screen = ref<ScreenState>(ready(false));
    await check(screen, async () => {
      icon.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      await vi.advanceTimersByTimeAsync(100);
      button.click();
    });
    await vi.advanceTimersByTimeAsync(50);
    screen.value = ready(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(samples()).toHaveLength(1);
    const [sample] = samples();
    expect(sample?.kind).toBe("check");
    expect(sample?.itemCount).toBe(2);
    expect(sample?.ms).toBeGreaterThanOrEqual(150);
    expect(sample?.ms).toBeLessThan(200);
  });

  it("pointercancel の後の click は、click の時刻から数える", async () => {
    const screen = ref<ScreenState>(ready(false));
    await check(screen, async () => {
      icon.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      await vi.advanceTimersByTimeAsync(100);
      icon.dispatchEvent(new Event("pointercancel", { bubbles: true }));
      button.click();
    });
    await vi.advanceTimersByTimeAsync(50);
    screen.value = ready(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(samples()[0]?.ms).toBeGreaterThanOrEqual(50);
    expect(samples()[0]?.ms).toBeLessThan(100);
  });

  it("30秒たっても表示が変わらなければ記録しない", async () => {
    const screen = ref<ScreenState>(ready(false));
    await check(screen, () => {
      button.click();
    });
    await vi.advanceTimersByTimeAsync(30_001);
    screen.value = ready(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(samples()).toEqual([]);
  });

  it("そのリストで起動してから最初のチェックだけを初回にする", async () => {
    const screen = ref<ScreenState>(ready(false));
    for (const next of [true, false]) {
      await check(screen, () => {
        button.click();
      });
      screen.value = ready(next);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(samples().map((s) => s.first)).toEqual([true, false]);
  });
});

describe("保存済みリストの表示の計測", () => {
  async function open(screen: Ref<ScreenState>) {
    onClick = () => {
      timing.startListOpen(listA);
    };
    button.click();
    await vi.advanceTimersByTimeAsync(20);
    timing.measureListShown(viewer, listA, screen);
    screen.value = ready(false);
    await vi.advanceTimersByTimeAsync(100);
  }

  it("カードを押してから商品を描くまでを記録する", async () => {
    await open(ref<ScreenState>({ type: "loading" }));
    expect(samples()).toHaveLength(1);
    expect(samples()[0]).toMatchObject({ kind: "list", first: true });
    expect(samples()[0]?.ms).toBeGreaterThanOrEqual(20);
  });

  it("保存済みでないリストは記録しない", async () => {
    saved = false;
    await open(ref<ScreenState>({ type: "loading" }));
    expect(samples()).toEqual([]);
  });

  it("カードを押さずに開いたときは記録しない", async () => {
    timing.measureListShown(viewer, listA, ref<ScreenState>(ready(false)));
    await vi.advanceTimersByTimeAsync(100);
    expect(samples()).toEqual([]);
  });

  it("記録しなかった表示の後に開いたときは、初回にしない", async () => {
    saved = false;
    await open(ref<ScreenState>({ type: "loading" }));
    saved = true;
    await open(ref<ScreenState>({ type: "loading" }));
    expect(samples().map((s) => s.first)).toEqual([false]);
  });
});
