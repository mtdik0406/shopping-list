import { mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import App from "@/App.vue";
import { routes } from "@/app/router";

async function mountAt(path: string) {
  const router = createRouter({ history: createMemoryHistory(), routes });
  await router.push(path);
  await router.isReady();
  return mount(App, { global: { plugins: [createPinia(), router] } });
}

describe("App", () => {
  it("ログインの画面を表示する", async () => {
    const wrapper = await mountAt("/login");

    expect(wrapper.get("h1").text()).toBe("買い物リスト");
    expect(wrapper.get("main button").text()).toBe("Googleでログイン");
  });

  it.each([
    ["/lists", "買い物"],
    ["/staples", "定番"],
    ["/settings", "設定"],
  ])("%s では下部タブを出し、%s を選択中にする", async (path, label) => {
    const wrapper = await mountAt(path);
    const nav = wrapper.get('nav[aria-label="メイン"]');

    expect(nav.findAll("a").map((a) => a.text())).toEqual([
      "買い物",
      "定番",
      "設定",
    ]);
    expect(nav.get('[aria-current="page"]').text()).toBe(label);
  });

  it("タブのない画面では下部タブを隠す", async () => {
    const wrapper = await mountAt("/login");

    expect(wrapper.find("nav").exists()).toBe(false);
  });

  it("トーストの読み上げ領域を常に置く", async () => {
    const wrapper = await mountAt("/");

    expect(wrapper.find('[role="status"]').exists()).toBe(true);
  });
});
