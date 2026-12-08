import type { BaseWrapper, DOMWrapper } from "@vue/test-utils";

export function getButton(
  wrapper: Pick<BaseWrapper<Node>, "findAll">,
  text: string,
): DOMWrapper<HTMLButtonElement> {
  const button = wrapper.findAll("button").find((b) => b.text() === text);
  if (!button) throw new Error(`「${text}」のボタンがない`);
  return button;
}
