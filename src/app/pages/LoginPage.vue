<script setup lang="ts">
import { onMounted } from "vue";
import LoginScreen from "@/features/auth/components/LoginScreen.vue";
import { showToast } from "@/shared/components/toast";
import { useSessionStore } from "../providers/session";

const FAILED = "ログインできませんでした";
const session = useSessionStore();
let busy = false;

onMounted(() => {
  if (session.auth.type === "signed-out" && session.auth.signInFailed)
    showToast(FAILED);
});

async function signIn() {
  if (busy) return;
  busy = true;
  try {
    await session.signIn();
  } catch {
    showToast(FAILED);
    busy = false;
  }
}
</script>

<template>
  <LoginScreen @sign-in="signIn" />
</template>
