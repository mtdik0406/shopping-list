import { describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { discardUnusedReauthentication } from "@/app/router/reauthentication";

function setUp() {
  const page = { template: "<p />" };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: "/settings/account/delete",
        name: "account-delete",
        component: page,
      },
      { path: "/lists", name: "lists", component: page },
    ],
  });
  // ログインし直して戻った印。取ると消える。
  const mark = { reauthenticated: true };
  discardUnusedReauthentication(router, () => {
    mark.reauthenticated = false;
    return Promise.resolve();
  });
  return { router, mark };
}

describe("ログインし直して戻った印（FR-009）", () => {
  it("戻った先が S-34 なら、S-34 が使えるよう残す", async () => {
    const { router, mark } = setUp();
    await router.push("/settings/account/delete");
    expect(mark.reauthenticated).toBe(true);
  });

  it("ほかの画面へ移ったら捨て、後で S-34 を開いても使えない", async () => {
    const { router, mark } = setUp();
    await router.push("/lists");
    await router.push("/settings/account/delete");
    expect(mark.reauthenticated).toBe(false);
  });
});
