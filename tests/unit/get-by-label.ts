import type { BaseWrapper, DOMWrapper } from "@vue/test-utils";

type Searchable = Pick<BaseWrapper<Node>, "findAll" | "get">;

/** ラベルの文言で、そのラベルが指す入力を探す。 */
export function getByLabel(
  wrapper: Searchable,
  text: string,
): Omit<DOMWrapper<Element>, "exists"> {
  const label = wrapper.findAll("label").find((l) => l.text() === text);
  const id = label?.attributes("for");
  if (id === undefined) throw new Error(`「${text}」のラベルがない`);
  return wrapper.get(`[id="${id}"]`);
}

/** 見出しで名前を付けた領域を探す。 */
export function getRegion(
  wrapper: Searchable,
  name: string,
): Omit<DOMWrapper<Element>, "exists"> {
  const heading = wrapper.findAll("h1, h2, h3").find((h) => h.text() === name);
  const id = heading?.attributes("id");
  if (id === undefined) throw new Error(`「${name}」の領域がない`);
  return wrapper.get(`[aria-labelledby="${id}"]`);
}
