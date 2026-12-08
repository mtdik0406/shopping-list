// S-35 グループから外れました（FR-007、ui.md S-35）。
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import RemovedScreen from "@/features/groups/components/RemovedScreen.vue";

const NOT_CLEARED = "この端末に保存したグループの内容を消せませんでした";

describe("S-35 グループから外れました", () => {
  it("端末の内容を消せていなければ、そのことと次に消し直すことを示す", () => {
    const wrapper = mount(RemovedScreen, { props: { dataLeft: true } });
    expect(wrapper.text()).toContain(NOT_CLEARED);
    expect(wrapper.text()).toContain(
      "次にアプリを開いたときに、もう一度消します。",
    );
  });

  it("消せていれば、消せなかったことは示さない", () => {
    const wrapper = mount(RemovedScreen, { props: { dataLeft: false } });
    expect(wrapper.text()).not.toContain(NOT_CLEARED);
  });
});
