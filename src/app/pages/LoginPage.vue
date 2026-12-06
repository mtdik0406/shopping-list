<script setup lang="ts">
import { computed, ref } from "vue";
import LoginScreen from "@/features/auth/components/LoginScreen.vue";
import { useSessionStore } from "../providers/session";

const session = useSessionStore();
const busy = ref(false);
const startFailed = ref(false);
const failed = computed(
  () =>
    startFailed.value ||
    (session.auth.type === "signed-out" && session.auth.signInFailed),
);

async function signIn() {
  busy.value = true;
  startFailed.value = false;
  try {
    await session.signIn();
  } catch {
    startFailed.value = true;
    busy.value = false;
  }
}
</script>

<template>
  <LoginScreen :busy="busy" :failed="failed" @sign-in="signIn" />
</template>
