import { readonly, ref } from 'vue'

const pending = ref(0)
export const pendingRequests = readonly(pending)

export function beginRequest(): () => void {
  pending.value++
  let ended = false
  return () => {
    if (ended) return
    ended = true
    pending.value--
  }
}
