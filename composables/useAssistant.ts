import { useStsInfo } from "@sts-ai/sdk/vue";

/**
 * Open state of the chat + voice assistant, shared by every trigger (nav PO monogram,
 * hero PO badge). `toggle` is a no-op until sts-ai answers with voice or chat switched on.
 */
export function useAssistant() {
  const open = useState("ai-open", () => false);
  // Mounted on first open, then kept so the conversation (and a minimized call) survives closing.
  const mounted = useState("ai-mounted", () => false);
  const { info } = useStsInfo();
  const available = computed(() => Boolean(info.value && (info.value.services.speak || info.value.services.chat)));

  function toggle() {
    if (!available.value) return;
    mounted.value = true;
    open.value = !open.value;
  }

  return { open, mounted, available, toggle };
}
