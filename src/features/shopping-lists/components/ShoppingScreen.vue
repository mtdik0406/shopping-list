<script setup lang="ts">
import {
  ChevronLeft,
  CircleCheck,
  Ellipsis,
  Lock,
  ShoppingBasket,
} from "@lucide/vue";
import { computed, useTemplateRef, watch } from "vue";
import ShoppingItemRow from "./ShoppingItemRow.vue";
import { labelAssignee, type Member } from "../domain/assignee";
import type { ItemId, ListItem } from "../domain/item";
import {
  acceptsChanges,
  type ActiveList,
  type ClosedList,
  displayedStoreName,
  finishPlacement,
} from "../domain/list";
import {
  availableViews,
  countUnpurchased,
  partnerOf,
  summarizeView,
  toAssigneeView,
  type ViewKey,
} from "../domain/shopping-view";
import type { UserUid } from "@/features/groups/domain/user-uid";
import AppButton from "@/shared/components/AppButton.vue";
import { useElementHeight } from "@/shared/components/element-height";

export type ScreenState =
  | { readonly type: "loading" }
  | { readonly type: "missing" }
  | { readonly type: "failed" }
  /** オフラインで、端末に保存されていないリスト（ui.md 6.2）。 */
  | { readonly type: "unsaved" }
  | {
      readonly type: "ready";
      readonly list: ActiveList | ClosedList;
      /** 終了した日（「11月23日（月）」の形）。利用中は null。 */
      readonly closedOn: string | null;
      readonly items: readonly ListItem[];
    };

const props = defineProps<{
  state: ScreenState;
  /** 購入先の今の名前。購入先がなければ null。 */
  storeName: string | null;
  members: readonly Member[];
  viewerUid: UserUid;
  viewKey: ViewKey;
  /** オンラインが要る操作を押せない理由（ui.md 第4章「オフライン」）。 */
  unavailableReason?: string | undefined;
  /** 画面の下に固定する部分（footer の slot と、全部そろったときの「買い物を終える」）を移す先。 */
  footerTarget?: string | undefined;
  /** 追加・合算して光らせる行。seq が変わるたびに光らせ直す。 */
  flash?: { readonly itemId: ItemId; readonly seq: number } | undefined;
  /** 行に「未送信」を出す商品（ui.md 6.1）。 */
  unsentIds?: ReadonlySet<ItemId> | undefined;
}>();

const emit = defineEmits<{
  back: [];
  select: [key: ViewKey];
  toggle: [item: ListItem];
  open: [item: ListItem];
  /** 行を光らせ終えた。行を作り直しても光らせ直さないよう、呼び出し側で flash を消す。 */
  flashed: [];
  reload: [];
  more: [];
  finish: [];
}>();

const ready = computed(() =>
  props.state.type === "ready" ? props.state : undefined,
);
const partner = computed(() => {
  const uid = partnerOf(
    props.members.map((m) => m.uid),
    props.viewerUid,
  );
  return props.members.find((m) => m.uid === uid);
});
const view = computed(() =>
  toAssigneeView(props.viewKey, props.viewerUid, partner.value?.uid),
);
const summary = computed(() =>
  ready.value ? summarizeView(ready.value.items, view.value) : undefined,
);
const locked = computed(() =>
  ready.value ? !acceptsChanges(ready.value.list) : true,
);
const showsDoneCard = computed(
  () =>
    summary.value !== undefined &&
    summary.value.completion !== "none" &&
    !locked.value,
);
const isEmptyList = computed(() => ready.value?.items.length === 0);

function tabLabel(key: ViewKey): string {
  if (key === "self") return "自分";
  if (key === "partner") return partner.value?.nickname ?? "";
  return "すべて";
}

const tabs = computed(() => {
  return availableViews(partner.value?.uid).map((key) => ({
    key,
    label: tabLabel(key),
    count: ready.value
      ? countUnpurchased(
          ready.value.items,
          toAssigneeView(key, props.viewerUid, partner.value?.uid),
        )
      : undefined,
  }));
});

const storeLine = computed(() => {
  if (!ready.value) return "";
  return displayedStoreName(ready.value.list, props.storeName ?? "");
});

const progress = computed(() => {
  if (!summary.value) return undefined;
  const done = summary.value.purchased.length;
  const total = done + summary.value.unpurchased.length;
  return total === 0 ? undefined : { done, total };
});

// 「…」の中の「買い物を終える」は、ListActionsSheet が常に出す。
const finish = computed(() =>
  ready.value && !locked.value ? finishPlacement(ready.value.items) : "hidden",
);

function flashOf(item: ListItem) {
  return props.flash?.itemId === item.id ? props.flash.seq : undefined;
}

const UNAVAILABLE_TEXT = {
  missing: "リストがありません",
  failed: "読み込めませんでした",
  unsaved: "オフラインのため開けません",
} as const;

const unavailable = computed(() => {
  const { type } = props.state;
  return type === "missing" || type === "failed" || type === "unsaved"
    ? type
    : undefined;
});

// 光らせた行が画面の外にあれば、上に固定した部分の下まで動かす。
const stickyHeight = useElementHeight(useTemplateRef("sticky"));
const root = useTemplateRef("root");
// 動かす前の光らせる行。追加の結果より後に行が描かれることがあるので、行が出るまで待つ。
// 一度動かしたら、行を作り直しても（チェックで別の一覧へ移るなど）動かさない。
let unrevealed: ItemId | undefined;
watch(
  () => props.flash,
  (flash) => {
    unrevealed = flash?.itemId;
    reveal();
  },
  { flush: "post" },
);
watch(() => ready.value?.items, reveal, { flush: "post" });

function reveal() {
  if (unrevealed === undefined) return;
  const row = root.value?.querySelector(`[data-item-id="${unrevealed}"]`);
  if (!row) return;
  unrevealed = undefined;
  row.scrollIntoView({ block: "nearest" });
}

function assigneeOf(item: ListItem) {
  return props.viewKey === "all"
    ? labelAssignee(item.assigneeUid, props.viewerUid, props.members)
    : undefined;
}
</script>

<template>
  <main
    ref="root"
    class="shopping"
    :aria-busy="props.state.type === 'loading'"
    :style="{ '--row-scroll-margin-top': `${String(stickyHeight)}px` }"
  >
    <div ref="sticky" class="sticky">
      <header class="top">
        <button
          type="button"
          class="icon-button"
          aria-label="リスト一覧へ戻る"
          @click="emit('back')"
        >
          <ChevronLeft :size="24" aria-hidden="true" />
        </button>
        <slot v-if="ready" name="store-icon" />
        <div class="title">
          <h1 class="list-name">{{ ready?.list.name ?? "" }}</h1>
          <span v-if="storeLine !== ''" class="store-name">{{
            storeLine
          }}</span>
        </div>
        <button
          v-if="ready"
          type="button"
          class="icon-button"
          aria-label="その他"
          @click="emit('more')"
        >
          <span class="more">
            <Ellipsis :size="20" aria-hidden="true" />
          </span>
        </button>
      </header>
      <template v-if="!unavailable">
        <slot name="status" />
        <div v-if="ready?.closedOn" class="status-bar">
          <Lock :size="20" aria-hidden="true" />
          <span>{{ ready.closedOn }} 終了</span>
        </div>
        <div class="tabs" role="group" aria-label="担当で絞り込み">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            type="button"
            class="tab"
            :class="{ 'tab-on': tab.key === props.viewKey }"
            :aria-pressed="tab.key === props.viewKey"
            @click="emit('select', tab.key)"
          >
            {{
              tab.count === undefined
                ? tab.label
                : `${tab.label} ${String(tab.count)}`
            }}
          </button>
        </div>
        <div v-if="progress" class="progress">
          <div
            class="progress-bar"
            role="img"
            :aria-label="`${String(progress.total)}品中${String(progress.done)}品をカゴに入れた`"
          >
            <span
              class="progress-fill"
              :style="{
                width: `${String((progress.done / progress.total) * 100)}%`,
              }"
            />
          </div>
          <span class="progress-text" aria-hidden="true">
            <b class="progress-done">{{ progress.done }}</b> /
            {{ progress.total }}
          </span>
        </div>
      </template>
    </div>

    <div v-if="unavailable" class="unavailable">
      <p class="unavailable-text">{{ UNAVAILABLE_TEXT[unavailable] }}</p>
      <AppButton
        v-if="unavailable !== 'missing'"
        variant="secondary"
        @click="emit('reload')"
      >
        再読み込み
      </AppButton>
    </div>

    <template v-else>
      <ul v-if="!summary" class="rows" aria-hidden="true">
        <li v-for="n in 3" :key="n" class="skeleton" />
      </ul>

      <template v-else>
        <div v-if="showsDoneCard" class="done-card" role="status">
          <CircleCheck :size="40" aria-hidden="true" />
          <b class="done-title">
            {{
              summary.completion === "list"
                ? "全部そろいました"
                : "そろいました"
            }}
          </b>
        </div>

        <ul v-if="summary.unpurchased.length > 0" class="rows">
          <ShoppingItemRow
            v-for="item in summary.unpurchased"
            :key="item.id"
            :item="item"
            :assignee="assigneeOf(item)"
            :locked="locked"
            :unsent="props.unsentIds?.has(item.id) ?? false"
            :flash="flashOf(item)"
            @toggle="emit('toggle', item)"
            @open="emit('open', item)"
            @flashed="emit('flashed')"
          />
        </ul>
        <div v-else-if="!showsDoneCard" class="empty">
          <ShoppingBasket
            v-if="isEmptyList"
            class="empty-art"
            :size="64"
            :stroke-width="1.4"
            aria-hidden="true"
          />
          <b class="empty-title">
            {{ isEmptyList ? "商品なし" : "未購入なし" }}
          </b>
        </div>

        <template v-if="summary.purchased.length > 0">
          <h2 class="section-head">購入済み {{ summary.purchased.length }}</h2>
          <ul class="rows">
            <ShoppingItemRow
              v-for="item in summary.purchased"
              :key="item.id"
              :item="item"
              :assignee="assigneeOf(item)"
              :locked="locked"
              :unsent="props.unsentIds?.has(item.id) ?? false"
              :flash="flashOf(item)"
              @toggle="emit('toggle', item)"
              @open="emit('open', item)"
              @flashed="emit('flashed')"
            />
          </ul>
        </template>

        <div v-if="finish === 'after-list'" class="finish-after-list">
          <AppButton
            variant="secondary"
            :unavailable-reason="props.unavailableReason"
            @click="emit('finish')"
          >
            買い物を終える
          </AppButton>
        </div>
      </template>
    </template>
    <!-- 全部そろったときの「買い物を終える」は、入力欄（footer）の上に置く。 -->
    <Teleport
      defer
      :to="props.footerTarget ?? 'body'"
      :disabled="props.footerTarget === undefined"
    >
      <div v-if="finish === 'bottom'" class="finish-bottom">
        <AppButton
          variant="primary"
          block
          :unavailable-reason="props.unavailableReason"
          @click="emit('finish')"
        >
          買い物を終える
        </AppButton>
      </div>
      <slot name="footer" />
    </Teleport>
  </main>
</template>

<style scoped>
/* 入力欄の上に出るトースト（1行、取り消し付き）の高さ。末尾の行も、トーストに隠れない位置まで動かせるよう、その分を空ける。 */
.shopping {
  --toast-space: calc(var(--tap-min) + var(--space-4));

  padding: 0 var(--space-4) calc(var(--toast-space) + var(--space-2));
}

.top {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  min-height: 56px;
  margin: 0 calc(-1 * var(--space-2));
  padding: var(--space-5) 0 var(--space-2);
}

.icon-button {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: var(--tap-min);
  height: var(--tap-min);
  padding: 0;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text);
  cursor: pointer;
}

.icon-button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: calc(-1 * var(--focus-offset));
}

.more {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: var(--radius-full);
  background: var(--color-muted);
}

.title {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
}

.list-name {
  margin: 0;
  font: var(--text-list-name);
  overflow-wrap: anywhere;
}

.store-name {
  font: var(--text-caption);
  color: var(--color-text-secondary);
  overflow-wrap: anywhere;
}

.sticky {
  position: sticky;
  top: 0;
  z-index: 1;
  margin: 0 calc(-1 * var(--space-4));
  padding: 0 var(--space-4) var(--space-1);
  background: var(--color-bg);
}

.status-bar {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  min-height: var(--tap-min);
  margin-bottom: var(--space-2);
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-md);
  background: var(--color-muted);
  color: var(--color-offline);
  font: var(--text-button);
}

.tabs {
  display: flex;
  gap: var(--space-1);
  margin: var(--space-1) 0 var(--space-3);
  padding: var(--space-1);
  border-radius: var(--radius-md);
  background: var(--color-muted);
}

.tab {
  display: flex;
  flex: 1 1 0;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: var(--tap-min);
  padding: var(--space-1);
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-secondary);
  font: var(--text-button);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  cursor: pointer;
}

.tab:focus-visible {
  outline: var(--focus-ring);
  outline-offset: calc(-1 * var(--focus-offset));
}

.tab-on {
  box-shadow: inset 0 0 0 2px var(--color-action);
  background: var(--color-surface);
  color: var(--color-text);
}

.progress {
  display: flex;
  gap: var(--space-3);
  align-items: center;
  margin: 0 0 var(--space-3);
}

.progress-bar {
  flex: 1 1 auto;
  height: 8px;
  overflow: hidden;
  border-radius: var(--radius-full);
  background: var(--color-disabled);
}

.progress-fill {
  display: block;
  height: 100%;
  border-radius: var(--radius-full);
  background: var(--color-done);
  transition: width var(--dur-progress) ease;
}

.progress-text {
  font: var(--text-label);
  font-weight: 700;
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
}

.progress-done {
  font: var(--text-list-name);
  color: var(--color-text);
}

.rows {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.skeleton {
  height: var(--row-min-h);
  border-radius: var(--radius-lg);
  background: var(--color-muted);
}

.done-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  align-items: center;
  margin-bottom: var(--space-2);
  padding: var(--space-5) var(--space-4);
  border-radius: var(--radius-lg);
  background: var(--color-done-soft);
  color: var(--color-on-done-soft);
}

.done-title {
  font: var(--text-list-name);
}

.empty {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  align-items: center;
  padding: var(--space-6) var(--space-4);
}

.empty-art {
  color: var(--color-border-strong);
}

.empty-title {
  font: var(--text-body);
  font-weight: 700;
}

.section-head {
  margin: var(--space-5) var(--space-1) var(--space-2);
  font: var(--text-label);
  font-weight: 700;
  color: var(--color-text-secondary);
}

.finish-after-list {
  display: flex;
  justify-content: center;
  margin-top: var(--space-5);
}

.finish-bottom {
  padding: var(--space-3) var(--space-4);
  background: var(--color-bg);
}

.unavailable {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  align-items: center;
  padding: var(--space-8) var(--space-4);
}

.unavailable-text {
  margin: 0;
  font: var(--text-body);
}
</style>
