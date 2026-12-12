<script setup lang="ts">
import {
  Modal as AModal,
  Alert as AAlert,
  Button as AButton,
  Checkbox as ACheckbox,
} from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import type { RevisionMigration } from '@/modules/protohub-manager-ui/types'

defineProps<{
  versionName: string
  report?: RevisionMigration
  confirmed: boolean
  phase: '' | 'checking' | 'applying'
  error: string
  needsRecheck: boolean
  canApply: boolean
}>()
const emit = defineEmits<{
  close: []
  check: []
  submit: []
  'update:confirmed': [value: boolean]
}>()
const { t, locale } = useI18n()
const number = (value: number, fraction = 0) =>
  new Intl.NumberFormat(locale.value, { maximumFractionDigits: fraction }).format(value)
const modalWidth = 640
</script>
<template>
  <a-modal
    open
    centered
    :width="modalWidth"
    :style="{ maxWidth: 'calc(100vw - 32px)' }"
    :title="t('proto.revisionMigrationTitle')"
    :mask-closable="false"
    destroy-on-close
    wrap-class-name="revision-migration-modal"
    @cancel="emit('close')"
  >
    <div class="migration-body">
      <dl class="migration-summary">
        <div>
          <dt>{{ t('proto.versionName') }}</dt>
          <dd class="migration-version">{{ versionName }}</dd>
        </div>
        <template v-if="report">
          <div>
            <dt>{{ t('proto.revisionFiles') }}</dt>
            <dd>{{ number(report.fileCount) }}</dd>
          </div>
          <div>
            <dt>{{ t('proto.revisionSize') }}</dt>
            <dd>{{ number(report.totalBytes / 1024 / 1024, 2) }} MiB</dd>
          </div>
          <div>
            <dt>{{ t('proto.revisionMigrationShares') }}</dt>
            <dd>{{ number(report.sharesToBind) }}</dd>
          </div>
          <div>
            <dt>{{ t('proto.revisionMigrationReceipts') }}</dt>
            <dd>{{ number(report.receiptsToBind) }}</dd>
          </div>
        </template>
      </dl>
      <p v-if="phase" role="status" aria-live="polite">
        {{
          t(
            phase === 'checking'
              ? 'proto.revisionMigrationChecking'
              : 'proto.revisionMigrationApplying',
          )
        }}
      </p>
      <a-alert v-if="error" role="alert" type="error" show-icon :message="error" />
      <a-alert
        v-if="needsRecheck"
        role="status"
        type="warning"
        show-icon
        :message="t('proto.revisionMigrationUncertain')"
      />
      <a-alert type="warning" show-icon :message="t('proto.revisionMigrationPreparation')" />
      <a-checkbox
        :checked="confirmed"
        :disabled="!report || !!phase"
        @update:checked="emit('update:confirmed', $event)"
        >{{ t('proto.revisionMigrationConfirm') }}</a-checkbox
      >
    </div>
    <template #footer>
      <a-button @click="emit('close')">{{ t('common.cancel') }}</a-button>
      <a-button v-if="error || needsRecheck" :disabled="!!phase" @click="emit('check')">{{
        t('proto.revisionMigrationRecheck')
      }}</a-button>
      <a-button
        type="primary"
        :disabled="!canApply"
        :loading="phase === 'applying'"
        @click="emit('submit')"
        >{{ t('proto.revisionMigrationStart') }}</a-button
      >
    </template>
  </a-modal>
</template>
<style scoped>
.migration-body {
  display: grid;
  gap: var(--space-4);
}
.migration-body p,
.migration-summary {
  margin: 0;
}
.migration-summary {
  display: grid;
  gap: var(--space-2);
}
.migration-summary > div {
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr);
  gap: var(--space-3);
}
.migration-summary dt {
  color: var(--color-muted);
}
.migration-summary dd {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.migration-version {
  font-weight: 600;
}
:global(.revision-migration-modal .ant-modal-content) {
  padding: 0;
  overflow: hidden;
}
:global(.revision-migration-modal .ant-modal-header) {
  display: flex;
  align-items: center;
  min-height: 56px;
  margin: 0;
  padding: var(--space-4) var(--space-6);
  border-bottom: 1px solid var(--color-border);
}
:global(.revision-migration-modal .ant-modal-body) {
  max-height: calc(100dvh - 240px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: var(--space-6);
}
:global(.revision-migration-modal .ant-modal-footer) {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
  min-height: 56px;
  margin: 0;
  padding: var(--space-3) var(--space-6);
  border-top: 1px solid var(--color-border);
}
</style>
