<script setup lang="ts">
import { onMounted } from "vue";
import LoginScreen from "@/features/auth/components/LoginScreen.vue";
import { clearError, showError } from "@/shared/components/error-notice";
import { useSessionStore } from "../providers/session";

const FAILED = "ログインできませんでした";
const session = useSessionStore();
let busy = false;

onMounted(() => {
  if (session.auth.type === "signed-out" && session.auth.signInFailed)
    showError(FAILED);
});

async function signIn() {
  if (busy) return;
  busy = true;
  clearError();
  try {
    await session.signIn();
  } catch {
    showError(FAILED);
    busy = false;
  }
}
</script>

<template>
  <LoginScreen @sign-in="signIn" />
</template>
