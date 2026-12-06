<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import WelcomeScreen from "@/features/groups/components/WelcomeScreen.vue";
import { useSessionStore } from "../providers/session";

const session = useSessionStore();
const router = useRouter();
const busy = ref(false);
const failed = ref(false);
const initialNickname =
  session.auth.type === "signed-in"
    ? (session.auth.user.displayName ?? "")
    : "";

async function create(nickname: string) {
  busy.value = true;
  failed.value = false;
  try {
    const result = await session.createGroup(nickname);
    // 別の端末で先に所属していた場合も、所属を読み直したので振り分けに任せる。
    if (result.ok || result.error.code === "already-in-group") {
      await router.replace({ name: "lists" });
      return;
    }
    failed.value = true;
  } catch {
    failed.value = true;
  }
  busy.value = false;
}
</script>

<template>
  <WelcomeScreen
    :initial-nickname="initialNickname"
    :busy="busy"
    :failed="failed"
    @create="create"
  />
</template>
