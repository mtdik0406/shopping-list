<script setup lang="ts">
import { Check, ChevronLeft, Lock } from "@lucide/vue";
import { computed, ref } from "vue";
import ListNameField from "./ListNameField.vue";
import MemberAvatar from "./MemberAvatar.vue";
import { labelAssignee, type Member } from "../domain/assignee";
import { carryOverCandidates } from "../domain/carry-over";
import type { ItemId, ListItem } from "../domain/item";
import {
  type ActiveList,
  type ClosedList,
  displayedStoreName,
  resolveListName,
} from "../domain/list";
import { inAddedOrder } from "../domain/shopping-view";
import type { UserUid } from "@/features/groups/domain/user-uid";
import AppButton from "@/shared/components/AppButton.vue";
import { showsQuantity } from "@/shared/components/quantity-display";
import {
  type CalendarDate,
  formatCalendarDate,
  nextDay,
} from "@/shared/utils/calendar-date";

export type CarryOverState =
  | { readonly type: "loading" }
  | { readonly type: "missing" }
  | { readonly type: "failed" }
  | {
      readonly type: "ready";
      readonly list: ActiveList | ClosedList;
      readonly items: readonly ListItem[];
    };

const props = defineProps<{
  state: CarryOverState;
  /** 購入先の今の名前。購入先がなければ null。 */
  storeName: string | null;
  members: readonly Member[];
  viewerUid: UserUid;
  today: CalendarDate;
  /** オンラインが要る操作を押せない理由（ui.md 第4章「オフライン」）。 */
  unavailableReason?: string | undefined;
  /** 作成のボタンを移す先。 */
  footerTarget?: string | undefined;
}>();

const emit = defineEmits<{
  back: [];
  reload: [];
  create: [input: { selectedIds: ReadonlySet<ItemId>; name: string }];
}>();

const ready = computed(() =>
  props.state.type === "ready" ? props.state : undefined,
);

// 初期は全選択（ui.md S-18）。外したものだけを覚え、後から届いた未購入も選んだ状態で出す。
const excluded = ref<ReadonlySet<ItemId>>(new Set());
const name = ref("");

const candidates = computed(() =>
  ready.value ? inAddedOrder(carryOverCandidates(ready.value.items)) : [],
);
const selectedIds = computed(
  () =>
    new Set(
      candidates.value
        .filter((item) => !excluded.value.has(item.id))
        .map((item) => item.id),
    ),
);

function toggle(id: ItemId) {
  const next = new Set(excluded.value);
  if (!next.delete(id)) next.add(id);
  excluded.value = next;
}

// 引き継ぎ先は元と同じ購入先の新規リスト（FR-028）なので、購入先の今の名前を先に出す。購入先が消えていれば、終了済みのリストだけ終了時の名前を出す。
const storeLine = computed(() =>
  ready.value
    ? (props.storeName ?? displayedStoreName(ready.value.list, ""))
    : "",
);

const purchaseDate = computed(() => nextDay(props.today));
const dateName = computed(() => formatCalendarDate(purchaseDate.value));
const nameError = computed(() => {
  const resolved = resolveListName(name.value, purchaseDate.value);
  return !resolved.ok && resolved.error.code === "name-too-long"
    ? `名前は${String(resolved.error.max)}文字以内`
    : undefined;
});
const createUnavailable = computed(() => {
  if (props.unavailableReason !== undefined) return props.unavailableReason;
  if (selectedIds.value.size === 0) return "1品以上選んでください";
  return nameError.value;
});

function assigneeOf(item: ListItem) {
  return labelAssignee(item.assigneeUid, props.viewerUid, props.members);
}

function submit() {
  emit("create", { selectedIds: selectedIds.value, name: name.value });
}
</script>

<!-- ui.md S-18 未購入を新しいリストへ。 -->
<template>
  <main class="carry-over" :aria-busy="props.state.type === 'loading'">
    <header class="top">
      <button
        type="button"
        class="icon-button"
        aria-label="元のリストへ戻る"
        @click="emit('back')"
      >
        <ChevronLeft :size="24" aria-hidden="true" />
      </button>
      <div class="title">
        <h1 class="heading">未購入を新しいリストへ</h1>
        <span v-if="ready" class="source">{{ ready.list.name }} から</span>
      </div>
    </header>

    <div
      v-if="props.state.type === 'missing' || props.state.type === 'failed'"
      class="unavailable"
    >
      <p class="unavailable-text">
        {{
          props.state.type === "missing"
            ? "リストがありません"
            : "読み込めませんでした"
        }}
      </p>
      <AppButton
        v-if="props.state.type === 'failed'"
        variant="secondary"
        @click="emit('reload')"
      >
        再読み込み
      </AppButton>
    </div>

    <ul v-else-if="!ready" class="rows" aria-hidden="true">
      <li v-for="n in 3" :key="n" class="skeleton" />
    </ul>

    <template v-else>
      <div class="fields">
        <ListNameField
          v-model="name"
          :date-name="dateName"
          :error="nameError"
        />
        <div class="store" :aria-label="`購入先 ${storeLine}（変更不可）`">
          <Lock :size="20" aria-hidden="true" />
          <span aria-hidden="true">{{ storeLine }}</span>
        </div>
      </div>

      <h2 class="section-head">
        未購入 {{ selectedIds.size }}/{{ candidates.length }}
      </h2>
      <ul v-if="candidates.length > 0" class="rows">
        <li v-for="item in candidates" :key="item.id">
          <button
            type="button"
            class="row"
            :aria-pressed="selectedIds.has(item.id)"
            @click="toggle(item.id)"
          >
            <span
              class="box"
              :class="{ 'box-on': selectedIds.has(item.id) }"
              aria-hidden="true"
            >
              <Check
                v-if="selectedIds.has(item.id)"
                :size="18"
                :stroke-width="3"
              />
            </span>
            <span class="name">{{ item.name }}</span>
            <MemberAvatar :label="assigneeOf(item)" />
            <span v-if="showsQuantity(item.quantity)" class="quantity">
              ×{{ item.quantity }}
            </span>
          </button>
        </li>
      </ul>
      <p v-else class="empty">未購入なし</p>
    </template>

    <Teleport
      defer
      :to="props.footerTarget ?? 'body'"
      :disabled="props.footerTarget === undefined"
    >
      <div v-if="ready" class="actions">
        <AppButton
          variant="primary"
          :unavailable-reason="createUnavailable"
          @click="submit"
        >
          {{ selectedIds.size }}品で新しいリストを作成
        </AppButton>
      </div>
    </Teleport>
  </main>
</template>

<style scoped>
.carry-over {
  padding: 0 var(--space-4) var(--space-6);
}

.top {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  min-height: 56px;
  margin: 0 calc(-1 * var(--space-2));
  padding: var(--space-5) 0 var(--space-1);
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

.title {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
}

.heading {
  margin: 0;
  font: var(--text-list-name);
  overflow-wrap: anywhere;
}

.source {
  font: var(--text-caption);
  color: var(--color-text-secondary);
  overflow-wrap: anywhere;
}

.fields {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  margin-top: var(--space-4);
}

.store {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  min-height: var(--tap-min);
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-md);
  background: var(--color-muted);
  color: var(--color-text);
  font: var(--text-button);
  overflow-wrap: anywhere;
}

.section-head {
  margin: var(--space-5) var(--space-1) var(--space-2);
  font: var(--text-label);
  font-weight: 700;
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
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

.row {
  display: flex;
  gap: var(--space-3);
  align-items: center;
  width: 100%;
  min-height: var(--row-min-h);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-separator);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.row:focus-visible {
  outline: var(--focus-ring);
  outline-offset: calc(-1 * var(--focus-offset));
}

.box {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 2px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  color: var(--color-on-action);
}

.box-on {
  border-color: var(--color-action);
  background: var(--color-action);
}

.name {
  flex: 1 1 auto;
  min-width: 0;
  font: var(--text-item);
  overflow-wrap: anywhere;
}

.quantity {
  flex: none;
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-full);
  background: var(--color-done-soft);
  color: var(--color-on-done-soft);
  font: var(--text-list-name);
  font-variant-numeric: tabular-nums;
}

.empty {
  margin: 0;
  padding: var(--space-6) var(--space-4);
  font: var(--text-body);
  font-weight: 700;
  text-align: center;
}

.actions {
  display: flex;
  justify-content: center;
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
