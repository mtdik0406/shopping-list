import type { AssigneeView } from "./assignee";
import type { ItemId, ListItem } from "./item";
import type { UserUid } from "@/features/groups/domain/user-uid";

/** 担当の切替（ui.md S-12。URL の who）。 */
export type ViewKey = "self" | "partner" | "all";

/** 相手がいないときは「相手」を選べないので、「自分」にする（FR-023）。 */
export function resolveViewKey(
  input: unknown,
  partnerUid: UserUid | undefined,
): ViewKey {
  if (input === "all") return "all";
  if (input === "partner" && partnerUid !== undefined) return "partner";
  return "self";
}

/** 選べる切替。相手がいないときは「相手」を出さない（FR-023）。 */
export function availableViews(partnerUid: UserUid | undefined): ViewKey[] {
  return partnerUid === undefined
    ? ["self", "all"]
    : ["self", "partner", "all"];
}

export function toAssigneeView(
  key: ViewKey,
  viewerUid: UserUid,
  partnerUid: UserUid | undefined,
): AssigneeView {
  if (key === "all") return { type: "all" };
  if (key === "partner" && partnerUid !== undefined)
    return { type: "member", uid: partnerUid };
  return { type: "member", uid: viewerUid };
}

/** グループは2人までなので、自分ではないメンバーが相手（FR-003）。 */
export function partnerOf(
  memberUids: readonly UserUid[],
  viewerUid: UserUid,
): UserUid | undefined {
  return memberUids.find((uid) => uid !== viewerUid);
}

/** 以前のメンバーの担当の商品は「すべて」にだけ出る。 */
export function inView(
  item: Pick<ListItem, "assigneeUid">,
  view: AssigneeView,
): boolean {
  return view.type === "all" || item.assigneeUid === view.uid;
}

type AdditionOutcome =
  | { readonly type: "added"; readonly itemId: ItemId }
  | {
      readonly type: "merged";
      readonly itemId: ItemId;
      readonly assigneeUid: UserUid;
    }
  | { readonly type: "already-applied" };

/**
 * 追加・合算した行のうち、光らせる行（ui.md S-12）。view は結果が届いた時点の表示。表示に出ない行を光らせると、
 * 後で表示を切り替えたときに光るので、出る行だけにする。新しい行は追加した担当、合算は今の担当（FR-020）で決める。
 */
export function itemToFlash(
  outcome: AdditionOutcome,
  addedAssigneeUid: UserUid,
  view: AssigneeView,
): ItemId | undefined {
  if (outcome.type === "already-applied") return undefined;
  const assigneeUid =
    outcome.type === "merged" ? outcome.assigneeUid : addedAssigneeUid;
  return inView({ assigneeUid }, view) ? outcome.itemId : undefined;
}

/** 切替に出す件数は未購入の数（ui.md S-12）。 */
export function countUnpurchased(
  items: readonly ListItem[],
  view: AssigneeView,
): number {
  return items.filter((item) => !item.purchased && inView(item, view)).length;
}

/**
 * none：表示中の担当に未購入がある、または商品がない。view：表示中の担当がそろった。
 * list：リストの商品がすべてそろった（ui.md S-12「そろったとき」）。
 */
type Completion = "none" | "view" | "list";

export interface ViewSummary {
  readonly unpurchased: readonly ListItem[];
  readonly purchased: readonly ListItem[];
  readonly completion: Completion;
}

const collator = new Intl.Collator("ja");

// 時刻を持たない以前の商品は先頭に置き、同じ時刻の商品は名前の順にして、更新のたびに行が動かないようにする。
function byAddedOrder(a: ListItem, b: ListItem): number {
  const at = (item: ListItem) => item.createdAt?.getTime() ?? 0;
  if (at(a) !== at(b)) return at(a) - at(b);
  return collator.compare(a.name, b.name);
}

/** 追加順（ui.md S-12）に並べ替えた写し。 */
export function inAddedOrder(items: readonly ListItem[]): ListItem[] {
  return [...items].sort(byAddedOrder);
}

/** 行は追加順（ui.md S-12）。 */
export function summarizeView(
  items: readonly ListItem[],
  view: AssigneeView,
): ViewSummary {
  const scoped = items.filter((item) => inView(item, view)).sort(byAddedOrder);
  const unpurchased = scoped.filter((item) => !item.purchased);
  const purchased = scoped.filter((item) => item.purchased);
  return {
    unpurchased,
    purchased,
    completion: completionOf(items, scoped, unpurchased),
  };
}

function completionOf(
  items: readonly ListItem[],
  scoped: readonly ListItem[],
  unpurchased: readonly ListItem[],
): Completion {
  const viewDone = scoped.length > 0 && unpurchased.length === 0;
  if (!viewDone) return "none";
  return items.every((item) => item.purchased) ? "list" : "view";
}
