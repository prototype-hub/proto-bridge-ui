<script setup lang="ts">
import { Tag as ATag } from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import type { Project } from '@/modules/protohub-manager-ui/types'
import { contentType } from '@/app/modules/extensions'
defineProps<{ project: Project }>()
const { t } = useI18n()
</script>
<template>
  <div class="project-metadata">
    <a-tag
      class="project-kind"
      :color="!project.projectType || project.projectType === 'prototype' ? 'blue' : 'purple'"
      :bordered="false"
      >{{
        !project.projectType || project.projectType === 'prototype'
          ? t('proto.projectTypePrototype')
          : contentType(project.projectType)
            ? t(contentType(project.projectType)!.labelKey)
            : project.projectType
      }}</a-tag
    >
    <span
      v-if="project.groupName"
      class="project-group"
      :aria-label="`${t('proto.projectGroup')}: ${project.groupName}`"
      >{{ project.groupName }}</span
    >
    <a-tag v-for="tag in project.tags" :key="tag">{{ tag }}</a-tag>
    <a-tag v-if="project.archivedTime != null">{{ t('proto.archived') }}</a-tag>
  </div>
</template>
<style scoped>
.project-metadata {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
  min-width: 0;
}
.project-group,
.project-metadata :deep(.ant-tag) {
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}
.project-group {
  font-size: var(--text-small);
  color: var(--color-muted);
}
.project-metadata :deep(.ant-tag) {
  margin: 0;
}
.project-kind {
  border-radius: var(--space-3);
  padding-inline: var(--space-2);
  font-weight: 500;
}
</style>
