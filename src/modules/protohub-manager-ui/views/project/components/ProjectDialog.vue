<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch, type PropType } from 'vue'
import { UploadOutlined } from '@ant-design/icons-vue'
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
import { usePermissions } from '@/shared/auth/provider'
import { projectPermissions } from '@/modules/protohub-manager-ui/routes/permissions'
import type { ProjectInput, ProjectDraft } from '@/modules/protohub-manager-ui/types'
import FormModal from '@/shared/components/FormModal.vue'
import ProjectCover from './ProjectCover.vue'
const props = defineProps({
  open: { type: Boolean, default: false },
  form: { type: Object as PropType<ProjectInput>, required: true },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
  fixedType: { type: String, default: undefined },
  editing: { type: Boolean, default: false },
})
const emit = defineEmits<{ close: []; save: [input: ProjectDraft] }>()
const { t } = useI18n()
const localForm = reactive<ProjectInput>({ name: '', description: '', cover: '' })
const fileInput = ref<HTMLInputElement>()
const coverFile = ref<File>()
const coverRemoval = ref(false)
const coverPreview = ref('')
const coverError = ref('')
function resetCoverFile() {
  if (coverPreview.value) URL.revokeObjectURL(coverPreview.value)
  coverPreview.value = ''
  coverFile.value = undefined
  coverError.value = ''
}
function chooseCover(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || props.busy) return
  if (
    !['image/png', 'image/jpeg'].includes(file.type) ||
    !file.size ||
    file.size > 5 * 1024 * 1024
  ) {
    coverError.value = t('proto.coverInvalid')
    return
  }
  resetCoverFile()
  coverRemoval.value = false
  coverFile.value = file
  coverPreview.value = URL.createObjectURL(file)
}
function removeCover() {
  resetCoverFile()
  coverRemoval.value = true
  localForm.cover = ''
}
const types = useResource(
  async (signal) => availableProjectTypes(await projectsApi.types({ signal, silent: true })),
  [],
)
const permissions = usePermissions()
const typeOptions = computed(() =>
  types.data.value
    .filter((type) => permissions.can(projectPermissions(type.value).project.save))
    .map((type) => ({ value: type.value, label: t(type.labelKey) })),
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
    (JSON.stringify(localForm) === baseline && !coverFile.value && !coverRemoval.value) ||
    window.confirm(t('proto.discardOrganization'))
  )
}
function close() {
  if (!props.busy && canClose()) emit('close')
}
function submit() {
  if (
    !props.editing &&
    (types.loading.value ||
      types.error.value ||
      !typeOptions.value.some(
        (option) => option.value === (props.fixedType || localForm.projectType),
      ))
  )
    return
  emit('save', {
    ...localForm,
    projectType: props.editing
      ? props.form.projectType || 'prototype'
      : props.fixedType || localForm.projectType,
    ...(coverFile.value ? { coverFile: coverFile.value } : {}),
    ...(coverRemoval.value ? { removeCover: true } : {}),
  })
}
onBeforeRouteLeave(canClose)
onBeforeRouteUpdate(canClose)
function beforeUnload(event: BeforeUnloadEvent) {
  if (
    props.open &&
    (JSON.stringify(localForm) !== baseline || coverFile.value || coverRemoval.value)
  ) {
    event.preventDefault()
    event.returnValue = ''
  }
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onUnmounted(() => {
  window.removeEventListener('beforeunload', beforeUnload)
  resetCoverFile()
})
watch(
  () => props.open,
  (open) => {
    resetCoverFile()
    coverRemoval.value = false
    if (open) {
      Object.assign(
        localForm,
        { name: '', description: '', cover: '', projectType: undefined },
        props.form,
      )
      if (props.editing) localForm.projectType ||= 'prototype'
      else if (props.fixedType) localForm.projectType = props.fixedType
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
    :title="fixedType ? typeLabel : t('proto.projects')"
    :width="520"
    :model="localForm"
    :busy="busy"
    :error="error"
    form-name="project-editor"
    @cancel="close"
    @submit="submit"
    ><a-form-item
      v-if="!fixedType"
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
    ><a-alert
      v-if="
        fixedType &&
        !editing &&
        !types.loading.value &&
        (types.error.value || !typeOptions.some((option) => option.value === fixedType))
      "
      type="error"
      :message="types.error.value || t('proto.projectTypeUnavailable')"
    >
      <template #action
        ><a-button size="small" @click="types.load">{{ t('common.retry') }}</a-button></template
      > </a-alert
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
    ><a-form-item :label="t('proto.coverImage')">
      <div class="cover-editor">
        <img
          v-if="coverPreview"
          class="cover-draft-preview"
          :src="coverPreview"
          :alt="t('proto.coverImage')"
          width="96"
          height="72"
        />
        <project-cover
          v-else-if="localForm.cover"
          :value="localForm.cover"
          :name="localForm.name || t('proto.projects')"
        />
        <div class="cover-actions">
          <a-button :disabled="busy" @click="fileInput?.click()"
            ><template #icon><upload-outlined /></template
            >{{
              t(localForm.cover || coverFile ? 'proto.coverReplace' : 'proto.coverUpload')
            }}</a-button
          >
          <a-button
            v-if="localForm.cover || coverFile"
            type="text"
            :disabled="busy"
            @click="removeCover"
            >{{ t('proto.coverRemove') }}</a-button
          >
        </div>
      </div>
      <input
        ref="fileInput"
        class="cover-file-input"
        type="file"
        accept="image/png,image/jpeg"
        :aria-label="t('proto.coverUpload')"
        :disabled="busy"
        @change="chooseCover"
      />
      <p class="cover-requirements">{{ t('proto.coverRequirements') }}</p>
      <p v-if="coverError" class="cover-error" role="alert">{{ coverError }}</p>
    </a-form-item>
  </form-modal>
</template>
<style scoped>
.cover-editor,
.cover-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.cover-draft-preview {
  flex: 0 0 auto;
  width: 96px;
  height: 72px;
  object-fit: cover;
  border-radius: var(--radius);
}
.cover-file-input[type='file'] {
  display: none;
}
.cover-requirements,
.cover-error {
  margin: var(--space-2) 0 0;
  font-size: var(--text-small);
}
.cover-requirements {
  color: var(--color-muted);
}
.cover-error {
  color: var(--color-text);
}
</style>
