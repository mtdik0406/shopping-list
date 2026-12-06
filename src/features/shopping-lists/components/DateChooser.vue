<script setup lang="ts">
import { CalendarDays, ChevronLeft, ChevronRight } from "@lucide/vue";
import { computed, ref } from "vue";
import { isSelectablePurchaseDate } from "../domain/list";
import {
  type CalendarDate,
  compareCalendarDates,
  daysInMonth,
  formatCalendarDate,
  formatDayOfMonth,
  nextDay,
  weekdayOf,
} from "@/shared/utils/calendar-date";

const date = defineModel<CalendarDate>({ required: true });

const props = defineProps<{ today: CalendarDate }>();

const tomorrow = computed(() => nextDay(props.today));
const isTomorrow = computed(
  () => compareCalendarDates(date.value, tomorrow.value) === 0,
);
const calendarOpen = ref(false);
const shown = ref({ year: date.value.year, month: date.value.month });

const atFirstMonth = computed(
  () =>
    shown.value.year === props.today.year &&
    shown.value.month === props.today.month,
);

const leadingBlanks = computed(() => weekdayOf({ ...shown.value, day: 1 }));

const days = computed(() =>
  Array.from(
    { length: daysInMonth(shown.value.year, shown.value.month) },
    (_, i) => {
      const day: CalendarDate = { ...shown.value, day: i + 1 };
      return {
        date: day,
        past: !isSelectablePurchaseDate(day, props.today),
        today: compareCalendarDates(day, props.today) === 0,
        selected: compareCalendarDates(day, date.value) === 0,
      };
    },
  ),
);

function moveMonth(delta: number) {
  const index = shown.value.year * 12 + shown.value.month - 1 + delta;
  shown.value = { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

function pickTomorrow() {
  date.value = tomorrow.value;
  calendarOpen.value = false;
}

function toggleCalendar() {
  if (!calendarOpen.value)
    shown.value = { year: date.value.year, month: date.value.month };
  calendarOpen.value = !calendarOpen.value;
}

function pick(day: CalendarDate) {
  date.value = day;
  calendarOpen.value = false;
}
</script>

<template>
  <div class="date-chooser">
    <div class="chips">
      <button
        type="button"
        class="chip"
        :aria-pressed="isTomorrow ? 'true' : 'false'"
        @click="pickTomorrow"
      >
        明日 {{ formatDayOfMonth(tomorrow) }}
      </button>
      <button
        type="button"
        class="chip"
        :aria-pressed="isTomorrow ? 'false' : 'true'"
        :aria-expanded="calendarOpen ? 'true' : 'false'"
        @click="toggleCalendar"
      >
        <CalendarDays :size="20" aria-hidden="true" />
        {{ isTomorrow ? "ほかの日" : formatDayOfMonth(date) }}
      </button>
    </div>
    <div
      v-if="calendarOpen"
      class="calendar"
      role="group"
      aria-label="日付を選ぶ"
    >
      <div class="calendar-head">
        <button
          type="button"
          class="calendar-nav"
          aria-label="前の月"
          :disabled="atFirstMonth"
          @click="moveMonth(-1)"
        >
          <ChevronLeft :size="24" aria-hidden="true" />
        </button>
        <span class="calendar-month">
          {{ shown.year }}年{{ shown.month }}月
        </span>
        <button
          type="button"
          class="calendar-nav"
          aria-label="次の月"
          @click="moveMonth(1)"
        >
          <ChevronRight :size="24" aria-hidden="true" />
        </button>
      </div>
      <div class="calendar-grid">
        <span
          v-for="weekday in '日月火水木金土'"
          :key="weekday"
          class="calendar-weekday"
          aria-hidden="true"
        >
          {{ weekday }}
        </span>
        <span
          v-for="blank in leadingBlanks"
          :key="`blank-${blank}`"
          aria-hidden="true"
        />
        <button
          v-for="day in days"
          :key="day.date.day"
          type="button"
          class="calendar-day"
          :class="{ 'calendar-today': day.today }"
          :disabled="day.past"
          :aria-label="formatCalendarDate(day.date)"
          :aria-pressed="day.selected ? 'true' : 'false'"
          @click="pick(day.date)"
        >
          {{ day.date.day }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-height: var(--tap-min);
  padding: var(--space-2) var(--space-4);
  border: 1.5px solid var(--color-border-strong);
  border-radius: var(--radius-full);
  background: var(--color-surface);
  color: var(--color-text);
  font: var(--text-label);
  cursor: pointer;
}

.chip[aria-pressed="true"] {
  border-color: var(--color-action);
  background: var(--color-action);
  color: var(--color-on-action);
}

.chip:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}

/* マスは44px（ui.md S-11）。7列が画面幅320pxのシートに入るよう、左右の余白の内側まで広げる。 */
.calendar {
  margin: var(--space-3) calc(-1 * var(--space-3)) 0;
}

.calendar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.calendar-month {
  font: var(--text-button);
}

.calendar-nav {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--tap-min);
  height: var(--tap-min);
  border: 0;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-text);
  cursor: pointer;
}

.calendar-nav:disabled {
  color: var(--color-on-disabled);
  cursor: not-allowed;
}

.calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, 44px);
  justify-content: center;
  gap: 0;
}

.calendar-weekday {
  font: var(--text-caption);
  color: var(--color-text-secondary);
  text-align: center;
}

.calendar-day {
  width: 44px;
  height: 44px;
  padding: 0;
  border: 1.5px solid transparent;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-text);
  font: var(--text-label);
  cursor: pointer;
}

.calendar-today {
  border-color: var(--color-border-strong);
}

.calendar-day[aria-pressed="true"] {
  border-color: var(--color-action);
  background: var(--color-action);
  color: var(--color-on-action);
}

.calendar-day:disabled {
  color: var(--color-on-disabled);
  cursor: not-allowed;
}

.calendar-nav:focus-visible,
.calendar-day:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}
</style>
