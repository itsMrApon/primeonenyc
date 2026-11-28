<script setup lang="ts">
/**
 * Prime One assistant: chat + voice pop-up opened from the PO monogram in the nav.
 * A Vue port of chatcn's VoiceSession (chatcn.dev/docs/components/voice-session): same tokens,
 * sizes, states and layout (header + mode switch, orb stage, stacked transcript, footer controls).
 * Data comes from @sts-ai/sdk (useStsChat / useStsSpeak).
 * Desktop: card under the monogram. ≤767 px: sheet filling the screen below the nav.
 */
import { useStsChat, useStsInfo, useStsSpeak } from "@sts-ai/sdk/vue";
import type { OrbState } from "./VoiceOrb.vue";

const props = defineProps<{ open: boolean }>();
/** close = hide the panel (a live call keeps going in the mini pill); expand = reopen it. */
const emit = defineEmits<{ close: []; expand: [] }>();

const { info, error: infoError } = useStsInfo();
const chat = useStsChat();
const voice = useStsSpeak();

const voiceOn = computed(() => Boolean(info.value?.services.speak));
const chatOn = computed(() => chat.available.value);
const title = computed(
  () => info.value?.business.aiName || info.value?.services.chat?.assistantName || "Assistant"
);
const placeholder = computed(() => info.value?.services.chat?.inputPlaceholder || "Type a message…");

type Mode = "voice" | "text";
const mode = ref<Mode>("voice");
// Text first when the business has voice switched off.
watch(info, (v) => {
  if (v && !v.services.speak) mode.value = "text";
});
const textMode = computed(() => mode.value === "text");
const captions = ref(true);

/** chatcn session states, derived from the SDK's voice + chat state. */
type SessionState = "idle" | "connecting" | "listening" | "thinking" | "speaking" | "muted" | "error" | "ended";
const state = computed<SessionState>(() => {
  if (textMode.value) {
    if (chat.status.value === "thinking") return "thinking";
    if (chat.status.value === "error") return "error";
    return "idle";
  }
  const v = voice.state.value;
  if (v === "live") return voice.isAgentSpeaking.value ? "speaking" : voice.muted.value ? "muted" : "listening";
  return v;
});

/** sts-ai could not be reached (network, CORS or a site key that isn't allowed here). */
const offline = computed(() => !info.value && Boolean(infoError.value));

// "error" is chatcn's frozen, split orb for a dropped call; an unreachable server just idles.
const orbState = computed<OrbState>(() => (offline.value || state.value === "ended" ? "idle" : state.value));

/**
 * Visitor's mic loudness (0..1) during a call, like chatcn's `inputLevel`. The SDK only reports
 * the agent's level, so the mic is metered here on a second track of the same device.
 */
const inputLevel = ref(0);
let meter: { stream: MediaStream; ctx: AudioContext; raf: number } | null = null;
let meterWanted = false;
async function startMeter() {
  meterWanted = true;
  if (meter || !navigator.mediaDevices?.getUserMedia) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (!meterWanted || meter) return void stream.getTracks().forEach((t) => t.stop());
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const m = { stream, ctx, raf: 0 };
    meter = m;
    let env = 0;
    const tick = () => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const level = Math.min(1, Math.sqrt(sum / buf.length) * 5);
      env += (level - env) * (level > env ? 0.45 : 0.12);
      inputLevel.value = env;
      m.raf = requestAnimationFrame(tick);
    };
    m.raf = requestAnimationFrame(tick);
  } catch {
    // No permission or no device: the orb still moves, just without the visitor's voice.
  }
}
function stopMeter() {
  meterWanted = false;
  if (!meter) return;
  cancelAnimationFrame(meter.raf);
  meter.stream.getTracks().forEach((t) => t.stop());
  void meter.ctx.close();
  meter = null;
  inputLevel.value = 0;
}
watch(
  () => voice.state.value === "live" && !voice.muted.value,
  (on) => (on ? void startMeter() : stopMeter())
);

/** Orb level: the agent's voice while it speaks, the visitor's while listening. */
const orbLevel = () => (state.value === "speaking" ? voice.agentLevel.value : inputLevel.value);

/** chatcn MicLevel: three bars, rest heights, weighted by the input level. */
const MIC_REST = [0.4, 0.62, 0.46];
const MIC_WEIGHT = [0.6, 1, 0.72];
const micBars = computed(() =>
  MIC_REST.map((rest, i) =>
    voice.muted.value ? rest : Math.max(rest, Math.min(1, inputLevel.value * MIC_WEIGHT[i]! * 1.7))
  )
);

const LABELS: Record<SessionState, string> = {
  idle: "Ready",
  connecting: "Connecting",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
  muted: "Muted",
  error: "Connection lost",
  ended: "Call ended"
};

/** Call timer. */
const startedAt = ref<number>();
const endedAt = ref<number>();
const now = ref(Date.now());
let clock = 0;
watch(
  () => voice.state.value,
  (v, old) => {
    if (v === "live" && old !== "live") {
      startedAt.value = Date.now();
      endedAt.value = undefined;
      window.clearInterval(clock);
      clock = window.setInterval(() => (now.value = Date.now()), 1000);
    }
    if (v !== "live" && old === "live") {
      endedAt.value = Date.now();
      window.clearInterval(clock);
    }
  }
);
const elapsed = computed(() => (startedAt.value === undefined ? undefined : (endedAt.value ?? now.value) - startedAt.value));
function formatElapsed(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const ss = String(s % 60).padStart(2, "0");
  return m < 60 ? `${m}:${ss}` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${ss}`;
}

const statusLine = computed(() => {
  if (offline.value) return "Unavailable";
  const label = LABELS[state.value];
  if (!textMode.value && elapsed.value !== undefined && state.value !== "idle" && state.value !== "connecting")
    return `${label} · ${formatElapsed(elapsed.value)}`;
  return label;
});

const hint = computed(() => {
  if (offline.value) return "The assistant can’t be reached right now. Call us instead.";
  if (state.value === "error") return voice.error.value || "Check your network, then reconnect. The transcript is kept.";
  if (state.value === "muted") return "Unmute to talk, or switch to text";
  if (state.value === "idle") return "Talk or type. Switch any time.";
  return " ";
});

const showTranscript = computed(() => textMode.value || captions.value);

/**
 * Transcript segments (chat messages in text mode, live captions in voice mode), with the time
 * each first appeared, then grouped by speaker like chatcn's stacked Transcript.
 */
const firstSeen = new Map<string, number>();
let chatStartedAt: number | undefined;
interface Segment { id: string; role: "user" | "assistant"; text: string; live: boolean; at?: number }
const segments = computed<Segment[]>(() => {
  if (textMode.value && chat.messages.value.length && chatStartedAt === undefined) chatStartedAt = Date.now();
  const base = textMode.value ? chatStartedAt : startedAt.value;
  const stamp = (id: string) => {
    if (!firstSeen.has(id)) firstSeen.set(id, Date.now());
    return base === undefined ? undefined : Math.max(0, firstSeen.get(id)! - base);
  };
  if (textMode.value) {
    return chat.messages.value.map((m) => ({ id: m.id, role: m.role, text: m.content, live: false, at: stamp(m.id) }));
  }
  return voice.captions.value.map((c) => ({
    id: c.id,
    role: c.speaker === "agent" ? ("assistant" as const) : ("user" as const),
    text: c.text,
    live: !c.final,
    at: stamp(c.id)
  }));
});
const groups = computed(() => {
  const out: { key: string; role: Segment["role"]; speaker: string; at?: number; segments: Segment[] }[] = [];
  for (const s of segments.value) {
    const last = out[out.length - 1];
    if (last && last.role === s.role) last.segments.push(s);
    else out.push({ key: s.id, role: s.role, speaker: s.role === "user" ? "You" : title.value, at: s.at, segments: [s] });
  }
  return out;
});

/** Keep the transcript pinned to the bottom unless the visitor scrolled up. */
const scroller = ref<HTMLElement | null>(null);
let pinned = true;
function onScroll() {
  const el = scroller.value;
  if (el) pinned = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
}
watch(
  segments,
  async () => {
    await nextTick();
    const el = scroller.value;
    if (el && pinned) el.scrollTop = el.scrollHeight;
  },
  { deep: true }
);

/** Text input. */
const draft = ref("");
const textarea = ref<HTMLTextAreaElement | null>(null);
let composing = false;
const setComposing = (v: boolean) => (composing = v);
const canSend = computed(() => Boolean(draft.value.trim()) && chat.status.value !== "thinking" && chatOn.value);
function send(text = draft.value) {
  const t = text.trim();
  if (!t || chat.status.value === "thinking" || !chatOn.value) return;
  pinned = true;
  void chat.send(t);
  draft.value = "";
}
function onKey(e: KeyboardEvent) {
  if (e.key !== "Enter" || e.shiftKey || e.altKey || composing || e.isComposing) return;
  // chatcn "auto": Enter sends on a mouse/trackpad, ⌘/Ctrl+Enter on touch keyboards.
  if (window.matchMedia("(pointer: coarse)").matches && !(e.metaKey || e.ctrlKey)) return;
  e.preventDefault();
  send();
}

function switchMode(next: Mode) {
  mode.value = next;
  if (next === "text") requestAnimationFrame(() => textarea.value?.focus({ preventScroll: true }));
}

const startCall = () => void voice.start();
const endCall = () => void voice.stop();

const callActive = computed(() => voice.state.value === "live" || voice.state.value === "connecting");
/** Hidden panel + live call → mini pill, so the visitor can browse while talking. */
const minimized = computed(() => !props.open && callActive.value);

/** The X hangs up; minimizing (monogram, Esc, click outside) doesn’t. */
function endAndClose() {
  if (callActive.value) endCall();
  emit("close");
}

watch(
  () => props.open,
  (v) => {
    if (v && textMode.value) requestAnimationFrame(() => textarea.value?.focus({ preventScroll: true }));
  }
);
function onEsc(e: KeyboardEvent) {
  if (e.key === "Escape" && props.open) emit("close");
}
const root = ref<HTMLElement | null>(null);
function onOutside(e: PointerEvent) {
  const t = e.target as Element | null;
  if (!props.open || !t || root.value?.contains(t) || t.closest('[aria-controls="po-assistant"]')) return;
  emit("close");
}
onMounted(() => {
  window.addEventListener("keydown", onEsc);
  document.addEventListener("pointerdown", onOutside, true);
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onEsc);
  document.removeEventListener("pointerdown", onOutside, true);
  window.clearInterval(clock);
  stopMeter();
});
</script>

<template>
  <section
    id="po-assistant"
    ref="root"
    class="vs"
    :class="{ 'is-open': open, 'is-text': textMode, 'has-transcript': showTranscript }"
    :data-mode="mode"
    :data-session-state="state"
    role="dialog"
    aria-modal="false"
    :aria-label="title"
    :aria-hidden="!open"
    :inert="!open || undefined"
    data-lenis-prevent
  >
    <span class="sr-only" aria-live="polite">{{ LABELS[state] }}</span>

    <header class="vs-head">
      <div class="vs-head__orb" aria-hidden="true">
        <AssistantVoiceOrb v-if="textMode" :size="28" :state="orbState" :level="orbLevel" />
      </div>
      <div class="vs-head__text">
        <span class="vs-head__title">{{ title }}</span>
        <span class="vs-head__status" :class="{ 'is-error': state === 'error' || offline }">{{ statusLine }}</span>
      </div>
      <div class="vs-mode" role="radiogroup" aria-label="Conversation mode">
        <button
          v-for="opt in (['voice', 'text'] as const)"
          :key="opt"
          type="button"
          role="radio"
          class="vs-focus vs-mode__opt"
          :aria-checked="mode === opt"
          :tabindex="mode === opt ? 0 : -1"
          @click="switchMode(opt)"
          @keydown.left.right.up.down.prevent="switchMode(opt === 'voice' ? 'text' : 'voice')"
        >
          <svg v-if="opt === 'voice'" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M2.75 10.5v3M6.45 7v10M10.15 3.5v17M13.85 8.5v7M17.55 5.5v13M21.25 10.5v3" />
          </svg>
          <svg v-else viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5.5 5h13a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-13a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3M6.5 9.25h.01M6.5 12.25h.01M10.17 9.25h.01M10.17 12.25h.01M13.83 9.25h.01M13.83 12.25h.01M17.5 9.25h.01M17.5 12.25h.01M8 15.5h8" />
          </svg>
          {{ opt === "voice" ? "Voice" : "Text" }}
        </button>
      </div>
      <!-- Not in chatcn (it is embedded there); a pop-up needs a way out. -->
      <button
        type="button"
        class="vs-focus vs-btn is-ghost is-icon"
        :aria-label="callActive ? 'End call and close' : 'Close assistant'"
        :title="callActive ? 'End call and close' : 'Close'"
        @click="endAndClose"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </header>

    <div class="vs-stage" :inert="textMode || undefined">
      <div class="vs-stage__inner">
        <div class="vs-stage__col">
          <div class="vs-stage__orb">
            <AssistantVoiceOrb :size="224" :state="orbState" :level="orbLevel" />
          </div>
          <div class="vs-stage__label">
            <span class="vs-stage__state">
              <template v-if="offline">Unavailable</template>
              <span v-else-if="state === 'thinking'" class="vs-shimmer">Thinking</span>
              <template v-else-if="state === 'ended' && elapsed !== undefined">Call ended · {{ formatElapsed(elapsed) }}</template>
              <template v-else-if="state === 'connecting'">Connecting…</template>
              <template v-else>{{ LABELS[state] }}</template>
            </span>
            <span class="vs-stage__hint">{{ hint }}</span>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showTranscript" class="vs-transcript">
      <div
        ref="scroller"
        class="vs-scroll vs-scroll-fade vs-transcript__viewport"
        role="log"
        aria-label="Transcript"
        aria-live="off"
        tabindex="0"
        @scroll.passive="onScroll"
      >
        <div class="vs-transcript__content" :class="{ 'is-empty': segments.length === 0 }">
          <template v-if="segments.length === 0">
            <!-- Chat greeting + suggestions from sts-ai, shown as the assistant's first turn. -->
            <section v-if="textMode && chat.greeting.value" class="vs-group" data-role="assistant">
              <header class="vs-group__head"><span class="vs-group__who">{{ title }}</span></header>
              <p class="vs-seg">{{ chat.greeting.value }}</p>
              <div v-if="chat.suggestions.value.length" class="vs-suggest">
                <button v-for="s in chat.suggestions.value" :key="s" type="button" class="vs-focus vs-btn is-outline is-sm" @click="send(s)">{{ s }}</button>
              </div>
            </section>
            <div v-else class="vs-empty">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.75 10.5v3M6.45 7v10M10.15 3.5v17M13.85 8.5v7M17.55 5.5v13M21.25 10.5v3" /></svg>
              <p>
                <template v-if="textMode && !chatOn">Chat isn’t available right now.</template>
                <template v-else>What you and the assistant say appears here as you talk.</template>
              </p>
            </div>
          </template>

          <section v-for="g in groups" :key="g.key" class="vs-group" :data-role="g.role" :aria-label="g.speaker">
            <header class="vs-group__head">
              <span class="vs-group__who">{{ g.speaker }}</span>
              <time v-if="g.at !== undefined" class="vs-group__time">{{ formatElapsed(g.at) }}</time>
            </header>
            <div class="vs-group__segs">
              <p v-for="s in g.segments" :key="s.id" class="vs-seg">
                <span v-if="textMode && s.role === 'user'" class="vs-seg__typed">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 5h13a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-13a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3M6.5 9.25h.01M6.5 12.25h.01M10.17 9.25h.01M10.17 12.25h.01M13.83 9.25h.01M13.83 12.25h.01M17.5 9.25h.01M17.5 12.25h.01M8 15.5h8" /></svg>
                  <span class="sr-only">Typed: </span>
                </span>{{ s.text }}<span v-if="s.live" class="vs-caret" aria-hidden="true" />
              </p>
            </div>
          </section>
          <p v-if="textMode && chat.status.value === 'error' && chat.error.value" class="vs-system">{{ chat.error.value }}</p>
        </div>
      </div>
    </div>

    <footer class="vs-foot">
      <div v-if="textMode">
        <form class="vs-prompt" @submit.prevent="send()">
          <textarea
            ref="textarea"
            v-model="draft"
            class="vs-scroll vs-prompt__field"
            rows="1"
            name="message"
            aria-label="Message"
            autocomplete="off"
            :placeholder="placeholder"
            :disabled="!chatOn"
            @keydown="onKey"
            @compositionstart="setComposing(true)"
            @compositionend="setComposing(false)"
          />
          <button v-if="voiceOn" type="button" class="vs-focus vs-btn is-ghost is-icon" aria-label="Switch to voice" title="Switch to voice" @click="switchMode('voice')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.75 10.5v3M6.45 7v10M10.15 3.5v17M13.85 8.5v7M17.55 5.5v13M21.25 10.5v3" /></svg>
          </button>
          <button
            type="submit"
            class="vs-focus vs-send"
            :data-empty="!canSend || undefined"
            :aria-disabled="!canSend || undefined"
            aria-label="Send message"
            aria-keyshortcuts="Enter"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m18.5 11.5-4.73-4.73a2.5 2.5 0 0 0-3.54 0L5.5 11.5M12 19v-9" /></svg>
          </button>
        </form>
      </div>

      <div v-else-if="state === 'idle' || state === 'ended'" class="vs-foot__row">
        <button type="button" class="vs-focus vs-btn is-solid is-lg is-pill" :disabled="!voiceOn" @click="startCall">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5.5a3 3 0 0 1 6 0V10a3 3 0 0 1-6 0zM18.5 10a6.5 6.5 0 0 1-13 0M12 16.5V21" /></svg>
          {{ state === "ended" ? "Start a new call" : "Start talking" }}
        </button>
      </div>

      <div v-else-if="state === 'error'" class="vs-foot__row">
        <button type="button" class="vs-focus vs-btn is-outline is-lg is-round" @click="endAndClose">Close</button>
        <button type="button" class="vs-focus vs-btn is-solid is-lg is-pill" @click="startCall">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.49 17.46A8.5 8.5 0 1 0 6.54 5.49M8.21 8.65l-2.94-.26a2 2 0 0 1-1.82-2.16l.26-2.94" /></svg>
          Reconnect
        </button>
      </div>

      <div v-else class="vs-foot__row">
        <div class="vs-controls" role="group" aria-label="Call controls">
          <button
            type="button"
            class="vs-focus vs-ctrl is-mic"
            :class="{ 'is-inverted': voice.muted.value }"
            :aria-pressed="voice.muted.value"
            aria-label="Mute microphone"
            :title="voice.muted.value ? 'Unmute' : 'Mute'"
            :disabled="state === 'connecting'"
            @click="voice.setMuted(!voice.muted.value)"
          >
            <svg v-if="voice.muted.value" viewBox="0 0 24 24" aria-hidden="true"><path d="m4 4 16 16M9 5.75V5.5a3 3 0 0 1 6 0V10a3 3 0 0 1-.06.58M9.87 12.11l-.07-.07M18.5 10a6.5 6.5 0 0 1-.9 3.3M12.6 16.47A6.5 6.5 0 0 1 5.5 10M12 16.5V21" /></svg>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5.5a3 3 0 0 1 6 0V10a3 3 0 0 1-6 0zM18.5 10a6.5 6.5 0 0 1-13 0M12 16.5V21" /></svg>
            <span class="vs-level" aria-hidden="true">
              <span v-for="(s, i) in micBars" :key="i" :style="{ scale: `1 ${s.toFixed(3)}` }" />
            </span>
          </button>
          <button
            type="button"
            class="vs-focus vs-ctrl"
            :class="{ 'is-pressed': captions }"
            :aria-pressed="captions"
            aria-label="Captions"
            :title="captions ? 'Hide captions' : 'Show captions'"
            @click="captions = !captions"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3M7 11h2.5M12.5 11H17M7 15h6M16 15h1" /></svg>
          </button>
          <button type="button" class="vs-focus vs-ctrl is-end" @click="endCall">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13.75v1.5a1.5 1.5 0 0 0 1.5 1.5h2.75a1.5 1.5 0 0 0 1.5-1.5V13.6a11 11 0 0 1 6.5 0v1.65a1.5 1.5 0 0 0 1.5 1.5h2.75a1.5 1.5 0 0 0 1.5-1.5v-1.5a13 13 0 0 0-18 0" /></svg>
            {{ state === "connecting" ? "Cancel" : "End" }}
          </button>
        </div>
      </div>
    </footer>
  </section>

  <!-- Minimized call: orb + status; tap to reopen, mute and end stay at hand. -->
  <Transition name="vs-mini">
    <div v-if="minimized" class="vs-mini" role="region" :aria-label="`${title} call`">
      <button type="button" class="vs-focus vs-mini__open" aria-label="Open assistant" title="Open" @click="emit('expand')">
        <AssistantVoiceOrb :size="32" :state="orbState" :level="orbLevel" />
        <span class="vs-mini__text">
          <span class="vs-head__title">{{ title }}</span>
          <span class="vs-head__status">{{ statusLine }}</span>
        </span>
      </button>
      <button
        type="button"
        class="vs-focus vs-ctrl"
        :class="{ 'is-inverted': voice.muted.value }"
        :aria-pressed="voice.muted.value"
        aria-label="Mute microphone"
        :title="voice.muted.value ? 'Unmute' : 'Mute'"
        :disabled="state === 'connecting'"
        @click="voice.setMuted(!voice.muted.value)"
      >
        <svg v-if="voice.muted.value" viewBox="0 0 24 24" aria-hidden="true"><path d="m4 4 16 16M9 5.75V5.5a3 3 0 0 1 6 0V10a3 3 0 0 1-.06.58M9.87 12.11l-.07-.07M18.5 10a6.5 6.5 0 0 1-.9 3.3M12.6 16.47A6.5 6.5 0 0 1 5.5 10M12 16.5V21" /></svg>
        <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5.5a3 3 0 0 1 6 0V10a3 3 0 0 1-6 0zM18.5 10a6.5 6.5 0 0 1-13 0M12 16.5V21" /></svg>
      </button>
      <button type="button" class="vs-focus vs-ctrl is-end is-icon" aria-label="End call" title="End call" @click="endCall">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13.75v1.5a1.5 1.5 0 0 0 1.5 1.5h2.75a1.5 1.5 0 0 0 1.5-1.5V13.6a11 11 0 0 1 6.5 0v1.65a1.5 1.5 0 0 0 1.5 1.5h2.75a1.5 1.5 0 0 0 1.5-1.5v-1.5a13 13 0 0 0-18 0" /></svg>
      </button>
    </div>
  </Transition>
</template>

<style scoped>
/* chatcn tokens, light theme tinted to the site's cream (#ebeee0) and olive ink (#282c20). */
.vs,
.vs-mini {
  color-scheme: light;
  --chatcn-gray-100: oklch(0.955 0.008 110);
  --chatcn-gray-200: oklch(0.935 0.009 110);
  --chatcn-gray-300: oklch(0.91 0.01 110);
  --chatcn-gray-400: oklch(0.89 0.011 110);
  --chatcn-gray-600: oklch(0.8 0.012 110);
  --chatcn-gray-700: oklch(0.64 0.012 110);
  --chatcn-gray-800: oklch(0.53 0.012 110);
  --chatcn-gray-900: oklch(0.42 0.014 115);
  --chatcn-gray-1000: #282c20;
  --chatcn-accent: var(--chatcn-gray-1000);
  --chatcn-alpha-200: oklch(0.3 0.02 115 / 0.06);
  --chatcn-alpha-300: oklch(0.3 0.02 115 / 0.09);
  --chatcn-alpha-500: oklch(0.3 0.02 115 / 0.18);
  --chatcn-alpha-600: oklch(0.3 0.02 115 / 0.28);
  --chatcn-bg: #fbfbf7;
  --chatcn-bg-subtle: oklch(0.97 0.006 110);
  --chatcn-border: var(--chatcn-gray-400);
  --chatcn-border-strong: var(--chatcn-gray-600);
  --chatcn-card: #fbfbf7;
  --chatcn-fg: var(--chatcn-gray-1000);
  --chatcn-fg-faint: var(--chatcn-gray-700);
  --chatcn-fg-muted: var(--chatcn-gray-900);
  --chatcn-fg-subtle: var(--chatcn-gray-800);
  --chatcn-fill: var(--chatcn-gray-100);
  --chatcn-fill-active: var(--chatcn-gray-300);
  --chatcn-fill-hover: var(--chatcn-gray-200);
  --chatcn-inset: oklch(0.945 0.009 110);
  --chatcn-primary: var(--chatcn-gray-1000);
  --chatcn-primary-fg: var(--chatcn-bg);
  --chatcn-primary-hover: oklch(0.36 0.02 115);
  --chatcn-surface: #fff;
  --chatcn-red: oklch(0.56 0.19 25);
  --chatcn-radius-sm: 6px;
  --chatcn-radius-md: 8px;
  --chatcn-radius-2xl: 24px;
  --chatcn-ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --chatcn-ease-out-soft: cubic-bezier(0.25, 0.46, 0.45, 0.94);
  --chatcn-press-scale: 0.97;
  --chatcn-press-scale-icon: 0.94;
  --chatcn-shadow-xs: 0 0 0 1px oklch(0.3 0.02 115 / 0.1), 0 1px 2px oklch(0.3 0.02 115 / 0.06);
  --chatcn-shadow-sm: 0 0 0 1px oklch(0.3 0.02 115 / 0.09), 0 2px 4px oklch(0.3 0.02 115 / 0.06);
  --chatcn-shadow-md: 0 0 0 1px oklch(0.3 0.02 115 / 0.08), 0 8px 16px -4px oklch(0.3 0.02 115 / 0.12);
  --chatcn-shadow-lg: 0 0 0 1px oklch(0.3 0.02 115 / 0.08), 0 24px 48px -12px oklch(0.3 0.02 115 / 0.28);
  --ai-fg: var(--chatcn-fg); /* orb ink */

  background: var(--chatcn-card);
  color: var(--chatcn-fg);
  box-shadow: var(--chatcn-shadow-lg);
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  font-size: 14px;
  line-height: 20px;
  -webkit-font-smoothing: antialiased;
  pointer-events: auto;
}

/* Centred in the viewport. */
.vs {
  position: fixed;
  z-index: 60;
  top: 50%;
  left: 50%;
  /* chatcn demo frame: max-w-2xl × h-[27rem]. */
  width: min(42rem, calc(100vw - 32px));
  height: min(27rem, calc(100dvh - 32px));
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--chatcn-radius-2xl);
  transform-origin: 50% 50%;
  translate: -50% calc(-50% + 6px);
  scale: 0.96;
  opacity: 0;
  visibility: hidden;
  transition:
    opacity 0.14s var(--chatcn-ease-out),
    scale 0.14s var(--chatcn-ease-out),
    translate 0.14s var(--chatcn-ease-out),
    visibility 0s 0.14s;
}

.vs.is-open {
  translate: -50% -50%;
  scale: 1;
  opacity: 1;
  visibility: visible;
  transition:
    opacity 0.18s var(--chatcn-ease-out),
    scale 0.18s var(--chatcn-ease-out),
    translate 0.18s var(--chatcn-ease-out),
    visibility 0s;
}

.vs *,
.vs *::before,
.vs *::after,
.vs-mini *,
.vs-mini *::before,
.vs-mini *::after {
  box-sizing: border-box;
}

svg {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}

button {
  margin: 0;
  border: 0;
  background: none;
  font: inherit;
  color: inherit;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

p {
  margin: 0;
}

.vs-focus:focus-visible {
  outline: 2px solid var(--chatcn-accent);
  outline-offset: 2px;
}

/* Header */
.vs-head {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  height: 56px;
  flex-shrink: 0;
  padding: 0 12px 0 16px;
}

.vs-head__orb {
  position: absolute;
  left: 16px;
  top: 50%;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  translate: 0 -50%;
  opacity: 0;
  scale: 0.75;
  pointer-events: none;
  transition: opacity 0.2s var(--chatcn-ease-out), scale 0.2s var(--chatcn-ease-out);
}

.is-text .vs-head__orb {
  opacity: 1;
  scale: 1;
}

.vs-head__text {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  transition: translate 0.2s var(--chatcn-ease-out);
}

.is-text .vs-head__text {
  translate: 40px 0;
}

.vs-head__title,
.vs-head__status {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.is-text .vs-head__title,
.is-text .vs-head__status {
  padding-right: 40px;
}

.vs-head__title {
  font-size: 0.875rem;
  line-height: 1.25rem;
  font-weight: 500;
  letter-spacing: -0.003em;
}

.vs-head__status {
  font-size: 0.75rem;
  line-height: 1rem;
  color: var(--chatcn-fg-subtle);
  font-variant-numeric: tabular-nums;
}

.vs-head__status.is-error {
  color: var(--chatcn-red);
}

/* Mode switch */
.vs-mode {
  display: inline-grid;
  grid-template-columns: 1fr 1fr;
  height: 32px;
  flex-shrink: 0;
  padding: 2px;
  border-radius: var(--chatcn-radius-md);
  background: var(--chatcn-inset);
  box-shadow: inset 0 0 0 1px var(--chatcn-alpha-200);
}

.vs-mode__opt {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 10px 0 8px;
  border-radius: var(--chatcn-radius-sm);
  font-size: 0.8125rem;
  line-height: 1.25rem;
  font-weight: 500;
  white-space: nowrap;
  color: var(--chatcn-fg-subtle);
  user-select: none;
  transition: color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease;
}

.vs-mode__opt svg {
  width: 14px;
  height: 14px;
}

.vs-mode__opt:hover {
  color: var(--chatcn-fg-muted);
}

.vs-mode__opt[aria-checked="true"] {
  background: var(--chatcn-surface);
  color: var(--chatcn-fg);
  box-shadow: var(--chatcn-shadow-xs);
}

/* Buttons (chatcn Button: ghost / outline / solid; icon-md, sm, lg) */
.vs-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex-shrink: 0;
  height: 32px;
  padding: 0 12px;
  border-radius: var(--chatcn-radius-md);
  font-size: 0.875rem;
  line-height: 1.25rem;
  font-weight: 500;
  letter-spacing: -0.003em;
  white-space: nowrap;
  user-select: none;
  transition: background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, scale 0.15s ease;
}

.vs-btn:active {
  scale: var(--chatcn-press-scale);
  transition-duration: 0.1s;
}

.vs-btn:disabled {
  opacity: 0.5;
  pointer-events: none;
}

.vs-btn.is-ghost {
  color: var(--chatcn-fg-muted);
}

.vs-btn.is-ghost:hover {
  background: var(--chatcn-fill-hover);
  color: var(--chatcn-fg);
}

.vs-btn.is-outline {
  background: var(--chatcn-card);
  color: var(--chatcn-fg);
  box-shadow: var(--chatcn-shadow-xs);
}

.vs-btn.is-outline:hover {
  background: var(--chatcn-fill-hover);
}

.vs-btn.is-solid {
  background: var(--chatcn-primary);
  color: var(--chatcn-primary-fg);
}

.vs-btn.is-solid:hover {
  background: var(--chatcn-primary-hover);
}

.vs-btn.is-icon {
  width: 32px;
  padding: 0;
}

.vs-btn.is-icon:active {
  scale: var(--chatcn-press-scale-icon);
}

.vs-btn.is-sm {
  height: 28px;
  padding: 0 10px;
  border-radius: var(--chatcn-radius-sm);
  font-size: 0.8125rem;
  white-space: normal;
  text-align: left;
}

.vs-btn.is-lg {
  height: 36px;
  padding: 0 14px;
}

.vs-btn.is-round {
  border-radius: 999px;
}

.vs-btn.is-pill {
  padding: 0 16px 0 14px;
  border-radius: 999px;
}

/* Stage */
.vs-stage {
  display: grid;
  grid-template-rows: 1fr;
  flex-shrink: 0;
  opacity: 1;
  transition: grid-template-rows 0.28s var(--chatcn-ease-out), opacity 0.28s var(--chatcn-ease-out);
}

.vs:not(.has-transcript) .vs-stage {
  flex: 1;
}

.is-text .vs-stage {
  grid-template-rows: 0fr;
  opacity: 0;
}

.vs-stage__inner {
  display: flex;
  min-height: 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.vs-stage__col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 8px 0 20px;
}

.vs-stage__orb {
  display: grid;
  place-items: center;
  transition: scale 0.28s var(--chatcn-ease-out), margin 0.28s var(--chatcn-ease-out);
}

.has-transcript .vs-stage__orb {
  margin: -40px 0;
  scale: 0.64;
}

.vs-stage__label {
  display: flex;
  min-height: 40px;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 0 16px;
  text-align: center;
}

.vs-stage__state {
  font-size: 0.875rem;
  line-height: 1.25rem;
  font-weight: 500;
  letter-spacing: -0.003em;
  color: var(--chatcn-fg-muted);
}

[data-session-state="error"] .vs-stage__state {
  color: var(--chatcn-fg);
}

.vs-stage__hint {
  max-width: 18rem;
  font-size: 0.75rem;
  line-height: 1rem;
  color: var(--chatcn-fg-subtle);
  text-wrap: pretty;
}

/* Transcript (stacked layout) */
.vs-transcript {
  position: relative;
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  overflow: hidden;
  border-top: 1px solid var(--chatcn-border);
  animation: vs-fade-in 0.15s var(--chatcn-ease-out-soft);
}

.is-text .vs-transcript {
  border-top: 0;
}

.vs-transcript__viewport {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  outline: none;
  -webkit-overflow-scrolling: touch;
}

.vs-transcript__viewport:focus-visible {
  outline: 2px solid var(--chatcn-accent);
  outline-offset: -2px;
}

.vs-transcript__content {
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: 16px 20px;
}

.vs-transcript__content.is-empty {
  min-height: 100%;
}

.vs-empty {
  display: flex;
  min-height: 160px;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 0 24px;
  text-align: center;
}

.vs-empty svg {
  width: 20px;
  height: 20px;
  color: var(--chatcn-fg-subtle);
}

.vs-empty p {
  max-width: 15rem;
  font-size: 0.8125rem;
  line-height: 1.25rem;
  color: var(--chatcn-fg-subtle);
  text-wrap: pretty;
}

.vs-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.vs-group__head {
  display: flex;
  height: 20px;
  align-items: baseline;
  gap: 8px;
}

.vs-group__who {
  font-size: 0.8125rem;
  line-height: 1.25rem;
  font-weight: 500;
  color: var(--chatcn-fg-muted);
}

.vs-group__time {
  font-size: 0.75rem;
  line-height: 1rem;
  color: var(--chatcn-fg-subtle);
  font-variant-numeric: tabular-nums;
}

.vs-group__segs {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.vs-seg {
  max-width: 68ch;
  margin: 0 -8px;
  padding: 0 8px;
  border-radius: var(--chatcn-radius-sm);
  font-size: 0.9375rem;
  line-height: 1.5rem;
  letter-spacing: -0.006em;
  color: var(--chatcn-fg);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  text-wrap: pretty;
}

.vs-seg__typed {
  display: inline-flex;
  margin-right: 6px;
  translate: 0 0.12em;
  vertical-align: baseline;
}

.vs-seg__typed svg {
  width: 1em;
  height: 1em;
  color: var(--chatcn-fg-subtle);
}

.vs-suggest {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.vs-system {
  font-size: 0.75rem;
  line-height: 1rem;
  color: var(--chatcn-red);
  text-align: center;
}

.vs-caret {
  display: inline-block;
  width: 0.55em;
  height: 0.55em;
  margin-left: 2px;
  translate: 0 0.04em;
  border-radius: 0.12em;
  background: var(--chatcn-accent);
  vertical-align: baseline;
}

.vs-shimmer {
  font-weight: 500;
  color: transparent;
  background-image: linear-gradient(90deg, var(--chatcn-fg-subtle) 0%, var(--chatcn-fg-subtle) 40%, var(--chatcn-fg) 50%, var(--chatcn-fg-subtle) 60%, var(--chatcn-fg-subtle) 100%);
  background-size: 250% 100%;
  background-clip: text;
  -webkit-background-clip: text;
  animation: vs-shimmer 1.6s linear infinite;
}

.vs-scroll {
  scrollbar-width: thin;
  scrollbar-color: var(--chatcn-alpha-500) transparent;
}

.vs-scroll:hover {
  scrollbar-color: var(--chatcn-alpha-600) transparent;
}

@supports (animation-timeline: scroll()) {
  .vs-scroll-fade {
    mask-size: 100% calc(100% + 24px);
    mask-repeat: no-repeat;
    animation: vs-scroll-fade linear both;
    animation-timeline: scroll(self);
    animation-range: 0 48px;
  }
}

@keyframes vs-scroll-fade {
  from {
    mask-image: linear-gradient(to bottom, transparent, #000 24px);
    mask-position: 0 -24px;
  }
  to {
    mask-image: linear-gradient(to bottom, transparent, #000 24px);
    mask-position: 0 0;
  }
}

@keyframes vs-shimmer {
  from { background-position: 100% 0; }
  to { background-position: 0% 0; }
}

@keyframes vs-fade-in {
  from { opacity: 0; }
}

/* Footer */
.vs-foot {
  flex-shrink: 0;
  padding: 12px;
  border-top: 1px solid var(--chatcn-border);
}

.vs-foot__row {
  display: flex;
  justify-content: center;
  gap: 8px;
}

/* VoiceControls (md) */
.vs-controls {
  display: inline-flex;
  max-width: 100%;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border-radius: 999px;
  background: var(--chatcn-card);
  box-shadow: var(--chatcn-shadow-sm);
}

.vs-ctrl {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  min-width: 36px;
  flex-shrink: 0;
  border-radius: 999px;
  color: var(--chatcn-fg-muted);
  user-select: none;
  transition: background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, scale 0.15s ease;
}

.vs-ctrl:hover {
  background: var(--chatcn-fill-hover);
  color: var(--chatcn-fg);
}

.vs-ctrl:active {
  scale: var(--chatcn-press-scale-icon);
  transition-duration: 0.1s;
}

.vs-ctrl:disabled {
  opacity: 0.5;
  pointer-events: none;
}

.vs-ctrl.is-mic {
  padding: 0 10px 0 12px;
}

.vs-ctrl.is-pressed {
  background: var(--chatcn-fill);
  color: var(--chatcn-fg);
  box-shadow: inset 0 0 0 1px var(--chatcn-border-strong);
}

.vs-ctrl.is-pressed:hover {
  background: var(--chatcn-fill-hover);
}

.vs-ctrl.is-inverted,
.vs-ctrl.is-end {
  background: var(--chatcn-fg);
  color: var(--chatcn-bg);
}

.vs-ctrl.is-inverted:hover,
.vs-ctrl.is-end:hover {
  background: var(--chatcn-gray-900);
  color: var(--chatcn-bg);
}

.vs-ctrl.is-end {
  margin-left: 2px;
  padding: 0 14px 0 12px;
  font-size: 0.875rem;
  line-height: 1.25rem;
  font-weight: 500;
  letter-spacing: -0.003em;
}

.vs-ctrl.is-end:active {
  scale: var(--chatcn-press-scale);
}

.vs-level {
  display: flex;
  height: 12px;
  align-items: center;
  gap: 2px;
}

.vs-level span {
  width: 2px;
  height: 100%;
  border-radius: 999px;
  background: currentColor;
  transform-origin: center;
}

/* PromptInput (minimal) */
.vs-prompt {
  position: relative;
  display: flex;
  width: 100%;
  min-width: 0;
  align-items: flex-end;
  gap: 4px;
  padding: 6px;
  border-radius: var(--chatcn-radius-2xl);
  background: var(--chatcn-card);
  box-shadow: var(--chatcn-shadow-sm);
  cursor: text;
}

.vs-prompt:focus-within {
  box-shadow: 0 0 0 1px var(--chatcn-gray-900), 0 0 0 4px var(--chatcn-alpha-300);
}

.vs-prompt__field {
  display: block;
  flex: 1;
  min-width: 0;
  min-height: 36px;
  max-height: 40vh;
  padding: 6px 10px;
  border: 0;
  outline: none;
  resize: none;
  overflow-y: auto;
  overflow-wrap: anywhere;
  background: transparent;
  color: var(--chatcn-fg);
  font: inherit;
  font-size: 0.9375rem;
  line-height: 1.5rem;
  letter-spacing: -0.006em;
  field-sizing: content;
}

.vs-prompt__field::placeholder {
  color: var(--chatcn-fg-subtle);
}

.vs-prompt__field:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

/* SendButton (round, md) */
.vs-send {
  position: relative;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  border-radius: 999px;
  background: var(--chatcn-primary);
  color: var(--chatcn-primary-fg);
  user-select: none;
  transition: background-color 0.15s ease, color 0.15s ease, scale 0.15s ease;
}

.vs-send svg {
  stroke-width: 2;
}

.vs-send:hover {
  background: var(--chatcn-primary-hover);
}

.vs-send:active {
  scale: var(--chatcn-press-scale-icon);
}

.vs-send[data-empty] {
  background: var(--chatcn-fill-active);
  color: var(--chatcn-fg-faint);
  cursor: default;
}

.vs-send[data-empty]:active {
  scale: 1;
}

/* Mini pill (minimized call) */
.vs-mini {
  position: fixed;
  z-index: 60;
  left: 50%;
  bottom: calc(20px + env(safe-area-inset-bottom));
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: calc(100vw - 24px);
  padding: 4px;
  border-radius: 999px;
  translate: -50% 0;
}

.vs-mini__open {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 10px;
  height: 36px;
  padding: 0 14px 0 4px;
  border-radius: 999px;
  text-align: left;
  transition: background-color 0.15s ease;
}

.vs-mini__open:hover {
  background: var(--chatcn-fill-hover);
}

.vs-mini__text {
  display: flex;
  min-width: 0;
  flex-direction: column;
}

.vs-mini__text > span {
  line-height: 1rem;
}

.vs-ctrl.is-icon {
  width: 36px;
  margin-left: 0;
  padding: 0;
}

.vs-mini-enter-active,
.vs-mini-leave-active {
  transition: opacity 0.18s var(--chatcn-ease-out), translate 0.18s var(--chatcn-ease-out);
}

.vs-mini-enter-from,
.vs-mini-leave-to {
  opacity: 0;
  translate: -50% 8px;
}

/*
 * Transparent neon skin: no card, borders or dividers; text, orb and buttons glow in the
 * site's lime (#d2ff00, the Call us button). Ink stays olive so it reads on the cream page.
 */
.vs,
.vs-mini {
  --neon: #d2ff00;
  --neon-soft: rgb(210 255 0 / 0.35);
  --neon-glow: 0 0 6px rgb(210 255 0 / 0.95), 0 0 18px rgb(210 255 0 / 0.6);
  --chatcn-accent: var(--neon);
  background: transparent;
  box-shadow: none;
  text-shadow: var(--neon-glow);
  /* Soft frosted blur, no tint or border, so text stays readable over the 3D hero. */
  backdrop-filter: blur(18px) saturate(1.1);
  -webkit-backdrop-filter: blur(18px) saturate(1.1);
}

.vs-stage__orb,
.vs-head__orb,
.vs-mini__open > :first-child {
  filter: drop-shadow(0 0 4px var(--neon)) drop-shadow(0 0 14px rgb(210 255 0 / 0.7));
}

.vs-transcript,
.vs-foot {
  border-top: 0;
}

.vs-mode,
.vs-controls,
.vs-prompt,
.vs-btn.is-outline {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--neon), 0 0 12px var(--neon-soft);
}

.vs-prompt:focus-within {
  box-shadow: inset 0 0 0 1px var(--neon), 0 0 18px rgb(210 255 0 / 0.6);
}

.vs-mode__opt[aria-checked="true"],
.vs-btn.is-solid,
.vs-send,
.vs-ctrl.is-end,
.vs-ctrl.is-inverted,
.vs-ctrl.is-pressed {
  background: var(--neon);
  color: var(--chatcn-gray-1000);
  box-shadow: var(--neon-glow);
  text-shadow: none;
}

.vs-btn.is-solid:hover,
.vs-send:hover,
.vs-ctrl.is-end:hover,
.vs-ctrl.is-inverted:hover,
.vs-ctrl.is-pressed:hover {
  background: #e0ff4d;
  color: var(--chatcn-gray-1000);
}

.vs-btn.is-ghost:hover,
.vs-btn.is-outline:hover,
.vs-ctrl:hover,
.vs-mini__open:hover {
  background: var(--neon-soft);
}

.vs-send[data-empty] {
  background: transparent;
  color: var(--chatcn-fg-faint);
  box-shadow: inset 0 0 0 1px var(--neon-soft);
}

.vs-caret {
  box-shadow: var(--neon-glow);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

/* Touch: chatcn's pointer-coarse sizes (44 px targets, 16 px field text). */
@media (pointer: coarse) {
  .vs-btn.is-icon,
  .vs-ctrl {
    height: 44px;
    min-width: 44px;
  }

  .vs-btn.is-icon {
    width: 44px;
  }

  .vs-prompt__field {
    font-size: 1rem;
    letter-spacing: -0.01em;
  }
}

/* Phones: same 27rem card as desktop, under the nav row, 12 px from the edges. */
@media (max-width: 767px) {
  .vs {
    left: 12px;
    right: 12px;
    width: auto;
    height: min(27rem, calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)));
    translate: 0 calc(-50% + 6px);
  }

  .vs.is-open {
    translate: 0 -50%;
  }

  .vs-transcript__content {
    padding: 16px;
  }

  /* 16 px stops iOS zooming into the field. */
  .vs-prompt__field {
    font-size: 1rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .vs,
  .vs.is-open {
    translate: -50% -50%;
    scale: 1;
    transition: opacity 0.15s, visibility 0s;
  }

  .vs-shimmer {
    animation: none;
    color: var(--chatcn-fg-subtle);
    background-image: none;
  }

  .vs-head__orb,
  .vs-head__text,
  .vs-stage,
  .vs-stage__orb {
    transition: none;
  }
}

@media (prefers-reduced-motion: reduce) and (max-width: 767px) {
  .vs,
  .vs.is-open {
    translate: 0 -50%;
  }
}
</style>
