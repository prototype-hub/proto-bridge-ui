<script setup lang="ts">
defineProps<{ title: string }>()
</script>
<template>
  <section :aria-label="title"><slot /></section>
</template>
