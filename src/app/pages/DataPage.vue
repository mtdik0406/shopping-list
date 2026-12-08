<script setup lang="ts">
import { useRouter } from "vue-router";
import DataScreen from "@/features/groups/components/DataScreen.vue";

const router = useRouter();
</script>

<template>
  <DataScreen @back="router.push({ name: 'settings' })" />
</template>
