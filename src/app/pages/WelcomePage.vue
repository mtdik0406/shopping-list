<script setup lang="ts">
import { useRouter } from "vue-router";
import WelcomeScreen from "@/features/groups/components/WelcomeScreen.vue";
import { showToast } from "@/shared/components/toast";
import { useSessionStore } from "../providers/session";

const session = useSessionStore();
const router = useRouter();
let busy = false;
const initialNickname =
  session.auth.type === "signed-in"
    ? (session.auth.user.displayName ?? "")
    : "";

async function create(nickname: string) {
  if (busy) return;
  busy = true;
  try {
    const result = await session.createGroup(nickname);
    // 別の端末で先に所属していた場合も、所属を読み直したので振り分けに任せる。
    if (result.ok || result.error.code === "already-in-group") {
      await router.replace({ name: "lists" });
      return;
    }
    if (result.error.code === "not-allowed") {
      showToast(
        "このアカウントではグループを作成できません。招待を受けて参加してください",
      );
      busy = false;
      return;
    }
  } catch {
    // 下で知らせる。
  }
  showToast("グループを作成できませんでした");
  busy = false;
}
</script>

<template>
  <WelcomeScreen :initial-nickname="initialNickname" @create="create" />
</template>
