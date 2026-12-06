<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import RemovedScreen from "@/features/groups/components/RemovedScreen.vue";
import { useSessionStore } from "../providers/session";

const session = useSessionStore();
const router = useRouter();
const busy = ref(false);
const failed = ref(false);

async function backToWelcome() {
  busy.value = true;
  failed.value = false;
  try {
    await session.leaveLostGroup();
    await router.replace({ name: "welcome" });
  } catch {
    failed.value = true;
    busy.value = false;
  }
}
</script>

<template>
  <RemovedScreen :busy="busy" :failed="failed" @back="backToWelcome" />
</template>
