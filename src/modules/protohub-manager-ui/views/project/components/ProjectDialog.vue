<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, watch, type PropType } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import {
  Alert as AAlert,
  Button as AButton,
  FormItem as AFormItem,
  Input as AInput,
  Select as ASelect,
  Textarea as ATextarea,
} from 'ant-design-vue'
import { projectsApi } from '@/modules/protohub-manager-ui/api'
import { useResource } from '@/shared/composables/useResource'
import { availableProjectTypes } from '@/app/modules/project-types'
import { contentType } from '@/app/modules/extensions'
import { useI18n } from 'vue-i18n'
import type { ProjectInput } from '@/modules/protohub-manager-ui/types'
import FormModal from '@/shared/components/FormModal.vue'
import ProjectCover from './ProjectCover.vue'
import { safeProjectCover } from '@/modules/protohub-manager-ui/utils/project-organization'
const props = defineProps({
  open: { type: Boolean, default: false },
  form: { type: Object as PropType<ProjectInput>, required: true },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
  editing: { type: Boolean, default: false },
})
const emit = defineEmits<{ close: []; save: [input: ProjectInput] }>()
const { t } = useI18n()
const localForm = reactive<ProjectInput>({ name: '', description: '', cover: '' })
const types = useResource(
  async (signal) => availableProjectTypes(await projectsApi.types({ signal, silent: true })),
  [],
)
const typeOptions = computed(() =>
  types.data.value.map((type) => ({ value: type.value, label: t(type.labelKey) })),
)
const typeLabel = computed(() => {
  const value = localForm.projectType || 'prototype'
  const provider = contentType(value)
  return provider
    ? t(provider.labelKey)
    : value === 'prototype'
      ? t('proto.projectTypePrototype')
      : value
})
let baseline = ''
function canClose() {
  return (
    !props.open ||
    JSON.stringify(localForm) === baseline ||
    window.confirm(t('proto.discardOrganization'))
  )
}
function close() {
  if (!props.busy && canClose()) emit('close')
}
function submit() {
  if (!props.editing && !typeOptions.value.some((option) => option.value === localForm.projectType))
    return
  const cover =
    localForm.cover === props.form.cover ? props.form.cover : localForm.cover?.trim() || ''
  emit('save', {
    ...localForm,
    projectType: props.editing ? props.form.projectType || 'prototype' : localForm.projectType,
    cover,
  })
}
function validateCover(_rule: unknown, value: string | undefined) {
  return value === props.form.cover || !value?.trim() || safeProjectCover(value.trim())
    ? Promise.resolve()
    : Promise.reject(new Error(t('proto.coverInvalid')))
}
onBeforeRouteLeave(canClose)
onBeforeRouteUpdate(canClose)
function beforeUnload(event: BeforeUnloadEvent) {
  if (props.open && JSON.stringify(localForm) !== baseline) {
    event.preventDefault()
    event.returnValue = ''
  }
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onUnmounted(() => window.removeEventListener('beforeunload', beforeUnload))
watch(
  () => props.open,
  (open) => {
    if (open) {
      Object.assign(
        localForm,
        { name: '', description: '', cover: '', projectType: undefined },
        props.form,
      )
      if (props.editing) localForm.projectType ||= 'prototype'
      baseline = JSON.stringify(localForm)
      if (!props.editing) void types.load()
    } else {
      Object.assign(localForm, { name: '', description: '', cover: '', projectType: undefined })
      baseline = ''
    }
  },
  { immediate: true },
)
</script>
<template>
  <form-modal
    :open="open"
    :title="t('proto.projects')"
    :width="520"
    :model="localForm"
    :busy="busy"
    :error="error"
    form-name="project-editor"
    @cancel="close"
    @submit="submit"
    ><a-form-item
      name="projectType"
      :label="t('proto.projectType')"
      :rules="[{ required: true, message: t('common.required') }]"
    >
      <a-input v-if="editing" :value="typeLabel" disabled />
      <a-select
        v-else
        v-model:value="localForm.projectType"
        :options="typeOptions"
        :loading="types.loading.value"
        :disabled="types.loading.value || busy"
        :placeholder="t('proto.projectTypeChoose')"
      />
      <a-alert v-if="!editing && types.error.value" type="error" :message="types.error.value">
        <template #action
          ><a-button size="small" @click="types.load">{{ t('common.retry') }}</a-button></template
        >
      </a-alert> </a-form-item
    ><a-form-item
      name="name"
      :label="t('common.name')"
      :rules="[{ required: true, whitespace: true, message: t('common.required') }]"
      ><a-input v-model:value="localForm.name" :maxlength="128" /></a-form-item
    ><a-form-item name="description" :label="t('common.description')"
      ><a-textarea
        v-model:value="localForm.description"
        :rows="4"
        :maxlength="2000"
        show-count /></a-form-item
    ><a-form-item name="cover" :label="t('proto.coverUrl')" :rules="[{ validator: validateCover }]">
      <a-input v-model:value="localForm.cover" :maxlength="1024" autocomplete="off" />
      <project-cover
        v-if="localForm.cover"
        :value="localForm.cover"
        :name="localForm.name || t('proto.projects')"
      />
    </a-form-item>
  </form-modal>
</template>
