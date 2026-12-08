<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import WelcomeScreen from "@/features/groups/components/WelcomeScreen.vue";
import { clearError, showError } from "@/shared/components/error-notice";
import { useSessionStore } from "../providers/session";

const session = useSessionStore();
const router = useRouter();
let busy = false;
const notAllowed = ref(false);
const initialNickname =
  session.auth.type === "signed-in"
    ? (session.auth.user.displayName ?? "")
    : "";

async function create(nickname: string) {
  if (busy) return;
  busy = true;
  // 再び拒否されたときに出し直し、焦点を移して読ませる。
  notAllowed.value = false;
  clearError();
  try {
    const result = await session.createGroup(nickname);
    // 別の端末で先に所属していた場合も、所属を読み直したので振り分けに任せる。
    if (result.ok || result.error.code === "already-in-group") {
      await router.replace({ name: "lists" });
      return;
    }
    if (result.error.code === "not-allowed") {
      notAllowed.value = true;
      busy = false;
      return;
    }
  } catch {
    // 下で知らせる。
  }
  showError("グループを作成できませんでした");
  busy = false;
}
</script>

<template>
  <WelcomeScreen
    :initial-nickname="initialNickname"
    :not-allowed="notAllowed"
    :data-left="session.groupDataLeft"
    @create="create"
    @delete-account="router.push({ name: 'account-delete' })"
  />
</template>
