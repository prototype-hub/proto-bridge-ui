<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import {
  Alert as AAlert,
  Button as AButton,
  Checkbox as ACheckbox,
  Select as ASelect,
  Skeleton as ASkeleton,
} from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import type { RevisionVideo } from '../types/video-notes'
const props = defineProps<{
  video: RevisionVideo
  src: string
  captionSrc: string
  loading: boolean
  error: string
}>()
const emit = defineEmits<{ load: []; cancel: []; time: [milliseconds: number] }>()
const { t } = useI18n()
const player = ref<HTMLVideoElement>(),
  failed = ref(false),
  captionFailed = ref(false),
  captions = ref(false),
  speed = ref(1)
let tracks: TextTrackList | undefined
function trackChanged() {
  captions.value = !!tracks && Array.from(tracks).some((track) => track.mode === 'showing')
}
function stop() {
  tracks?.removeEventListener('change', trackChanged)
  tracks = undefined
  const element = player.value
  if (!element) return
  element.pause()
  element.removeAttribute('src')
  element.load()
}
function captionMode() {
  const tracks = player.value?.textTracks
  if (tracks)
    for (let index = 0; index < tracks.length; index++)
      tracks[index]!.mode = captions.value ? 'showing' : 'disabled'
}
function ready() {
  tracks?.removeEventListener('change', trackChanged)
  tracks = player.value?.textTracks
  tracks?.addEventListener('change', trackChanged)
  if (player.value) player.value.playbackRate = speed.value
  captionMode()
}
function seek(milliseconds: number) {
  if (!player.value || !props.src) return
  player.value.currentTime = Math.min(milliseconds, props.video.durationMs - 1) / 1000
  player.value.focus()
}
watch(
  () => props.src,
  async () => {
    failed.value = captionFailed.value = captions.value = false
    speed.value = 1
    if (!props.src) stop()
    await nextTick()
    ready()
  },
)
watch(captions, captionMode)
watch(speed, () => {
  if (player.value) player.value.playbackRate = speed.value
})
onBeforeUnmount(stop)
defineExpose({ seek, stop, pause: () => player.value?.pause() })
</script>
<template>
  <section class="video-player" :aria-label="t('proto.videoPlayer')">
    <div v-if="loading && !src" class="video-load" aria-live="polite">
      <a-skeleton active :paragraph="{ rows: 3 }" />
      <a-button @click="emit('cancel')">{{ t('proto.videoCancelLoad') }}</a-button>
    </div>
    <div v-else-if="!src" class="video-load">
      <p>{{ t('proto.videoLoadHint') }}</p>
      <a-button type="primary" @click="emit('load')">{{ t('proto.videoLoad') }}</a-button>
    </div>
    <video
      v-if="src"
      ref="player"
      :src="src"
      controls
      playsinline
      preload="metadata"
      :aria-label="video.title"
      @loadedmetadata="ready"
      @error="failed = true"
      @timeupdate="emit('time', Math.floor((player?.currentTime || 0) * 1000))"
    >
      <track
        v-if="captionSrc && video.caption"
        :key="captionSrc"
        kind="subtitles"
        :src="captionSrc"
        :srclang="video.caption.language"
        :label="video.caption.label"
        @load="ready"
        @error="captionFailed = true"
      />
    </video>
    <div v-if="src && !failed" class="video-player-controls">
      <label for="video-speed">{{ t('proto.videoSpeed') }}</label>
      <a-select
        id="video-speed"
        v-model:value="speed"
        :aria-label="t('proto.videoSpeed')"
        :options="[0.5, 1, 1.25, 1.5, 2].map((value) => ({ value, label: `${value}×` }))"
      />
      <a-checkbox v-if="captionSrc" v-model:checked="captions">{{
        t('proto.videoCaptionsOn')
      }}</a-checkbox>
    </div>
    <a-alert
      v-if="failed || captionFailed || error"
      type="error"
      show-icon
      :message="
        failed
          ? t('proto.videoDecodeFailed')
          : captionFailed
            ? t('proto.videoCaptionFailed')
            : error
      "
      role="alert"
    >
      <template #action
        ><a-button @click="emit('load')">{{ t('common.retry') }}</a-button></template
      >
    </a-alert>
  </section>
</template>
<style scoped>
.video-player {
  display: grid;
  gap: var(--space-3);
  min-width: 0;
}
video {
  display: block;
  width: 100%;
  max-height: 48vh;
  background: var(--color-text);
  border-radius: var(--radius);
}
.video-load {
  display: grid;
  justify-items: start;
  gap: var(--space-3);
  min-height: 180px;
  align-content: center;
  padding: var(--space-6);
  background: var(--color-background);
  border-radius: var(--radius);
}
.video-load p {
  margin: 0;
}
.video-player-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.video-player-controls .ant-select {
  min-width: 90px;
}
</style>
