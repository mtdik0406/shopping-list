<script setup lang="ts">
import { useRouter } from "vue-router";
import RemovedScreen from "@/features/groups/components/RemovedScreen.vue";
import { clearError, showError } from "@/shared/components/error-notice";
import { useSessionStore } from "../providers/session";

const session = useSessionStore();
const router = useRouter();
let busy = false;

async function backToWelcome() {
  if (busy) return;
  busy = true;
  clearError();
  try {
    await session.leaveLostGroup();
    await router.replace({ name: "welcome" });
  } catch {
    showError("はじめに戻れませんでした");
    busy = false;
  }
}
</script>

<template>
  <RemovedScreen
    :data-left="session.groupDataLeft"
    :lost-checks="session.lostChecks"
    @back="backToWelcome"
  />
</template>
