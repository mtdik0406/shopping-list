import { describe, expect, it, vi } from "vitest";
import { registerServiceWorker } from "@/app/providers/service-worker";

function setup() {
  const doc = document.implementation.createHTMLDocument();
  const update = vi.fn(() => Promise.resolve());
  const updateServiceWorker = vi.fn(() => Promise.resolve());
  let onNeedRefresh: (() => void) | undefined;
  registerServiceWorker((options) => {
    onNeedRefresh = options.onNeedRefresh;
    options.onRegisteredSW?.("/sw.js", {
      update,
    } as unknown as ServiceWorkerRegistration);
    return updateServiceWorker;
  }, doc);
  const show = (state: DocumentVisibilityState) => {
    vi.spyOn(doc, "visibilityState", "get").mockReturnValue(state);
    doc.dispatchEvent(new Event("visibilitychange"));
  };
  return {
    update,
    updateServiceWorker,
    needRefresh: () => onNeedRefresh?.(),
    show,
  };
}

describe("新しい版の Service Worker の反映", () => {
  it("表示中は再読み込みせず、画面が隠れたときに入れ替える", () => {
    const { updateServiceWorker, needRefresh, show } = setup();
    needRefresh();
    show("visible");
    expect(updateServiceWorker).not.toHaveBeenCalled();
    show("hidden");
    expect(updateServiceWorker).toHaveBeenCalledWith(true);
  });

  it("新しい版がなければ、画面が隠れても再読み込みしない", () => {
    const { updateServiceWorker, show } = setup();
    show("hidden");
    expect(updateServiceWorker).not.toHaveBeenCalled();
  });

  it("画面が表示に戻ると、新しい版を確かめる", () => {
    const { update, show } = setup();
    show("visible");
    expect(update).toHaveBeenCalled();
  });
});
