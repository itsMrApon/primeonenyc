<script setup lang="ts">
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useStsWizard } from "@sts-ai/sdk/vue";

const content = useHomeContent();

/** Hero card: top half starts the sts-ai voice tour, the PO badge opens the assistant. */
const assistant = useAssistant();
const tour = useStsWizard();
function toggleTour() {
  if (!tour.ready.value) return;
  if (tour.playing.value) tour.stop();
  else tour.start();
}
function onTourEsc(e: KeyboardEvent) {
  if (e.key === "Escape" && tour.playing.value) tour.stop();
}

/**
 * Signature (SVG wipe) is scrubbed by scroll like the reference: trigger is the
 * tracker (second 100vh of the track), "top center" → "bottom 80%", scrub 0.5,
 * signatureScroll = progress × 1000.
 */
const tracker = ref<HTMLElement | null>(null);
const track = ref<HTMLElement | null>(null);
const logo = ref<HTMLElement | null>(null);
const msg = ref<HTMLElement | null>(null);
const signatureScroll = ref(0);
const triggers: ScrollTrigger[] = [];

onMounted(() => {
  window.addEventListener("keydown", onTourEsc);
  gsap.registerPlugin(ScrollTrigger);
  const state = { p: 0 };
  const tween = gsap.to(state, {
    p: 1,
    ease: "none",
    onUpdate: () => (signatureScroll.value = state.p * 1000),
    scrollTrigger: { trigger: tracker.value, start: "top center", end: "bottom 80%", scrub: 0.5 }
  });
  if (tween.scrollTrigger) triggers.push(tween.scrollTrigger);

  // Lime PO logo + "Message from Prime One": hidden at the top, scrubbed in over
  // scroll 0.778 → 0.944 vh (700 → 850 at 900). The message keeps its −50 % x centring.
  const xCentre = (i: number) => (i === 1 ? -50 : 0);
  const reveal = gsap.fromTo(
    [logo.value, msg.value],
    { opacity: 0, xPercent: xCentre, y: () => fluidUnit() }, // 1u
    {
      opacity: 1,
      xPercent: xCentre,
      y: 0,
      ease: "power2.out",
      scrollTrigger: {
        trigger: track.value,
        start: () => `top+=${window.innerHeight * 0.778} top`,
        end: () => `top+=${window.innerHeight * 0.944} top`,
        scrub: true,
        invalidateOnRefresh: true
      }
    }
  );
  if (reveal.scrollTrigger) triggers.push(reveal.scrollTrigger);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onTourEsc);
  triggers.forEach((t) => t.kill());
});
</script>

<template>
  <!-- Sticky track mirrors original: 200vh track, sticky 100svh lime hero -->
  <div ref="track" data-hero data-gl-track="head" class="sticky-track home-hero">
    <div class="sticky-item home-hero">
      <section class="s home-hero">
        <div class="c home-hero">
          <!-- WebGL head paints into the fixed canvas behind; this is the DOM mount zone -->
          <div data-gl="head" data-sticky-hero="canvas" class="gl-canvas" aria-hidden="true" />

          <img
            ref="logo"
            class="hero-msg-logo"
            src="/images/misc/ln4-LN-logo-lime.svg"
            alt=""
            aria-hidden="true"
          />
          <p ref="msg" class="hero-msg">Message from Prime One</p>

          <!-- Signature: hidden at the top, writes itself left → right as the tracker scrolls. -->
          <div class="hero-signature" aria-hidden="true">
            <img
              class="hero-signature__img"
              src="/images/misc/signature-lime.svg"
              alt=""
              :style="{ '--p': signatureScroll / 1000 }"
            />
          </div>

          <div class="home-hero-next-race-w">
            <!-- Exact path from landonorris.com next-race outline -->
            <svg
              class="home-hero-next-race-outline"
              width="119"
              height="244"
              viewBox="0 0 119 244"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M118.5 6v232a5.5 5.5 0 0 1-5.5 5.5H6A5.5 5.5 0 0 1 .5 238V25A5.5 5.5 0 0 1 6 19.5h46.346c4.695 0 9.167-2 12.297-5.498l7.46-8.337A15.5 15.5 0 0 1 83.653.5H113a5.5 5.5 0 0 1 5.5 5.5Z"
                stroke="currentColor"
              />
            </svg>

            <!-- Top half: website tour ad (sts-ai voice tour; silent until a tour is published). -->
            <button
              type="button"
              class="nr-tour"
              :class="{ 'is-inert': !tour.ready.value, 'is-playing': tour.playing.value }"
              :aria-label="tour.playing.value ? 'Stop the website tour' : 'Start the website tour'"
              @click="toggleTour"
            >
              <span class="nr-text nr-label">{{ content.hero.tour.label }}</span>

              <!-- Mini browser: a cursor hops between sections while each lights up in turn. -->
              <svg class="nr-browser" viewBox="0 0 88 75" fill="none" aria-hidden="true">
                <rect class="nr-hl nr-hl--a" x="8" y="18" width="72" height="18" rx="3" />
                <rect class="nr-hl nr-hl--b" x="8" y="41" width="33" height="14" rx="3" />
                <rect class="nr-hl nr-hl--c" x="47" y="41" width="33" height="14" rx="3" />
                <g stroke="currentColor" stroke-width="1.2">
                  <rect x="1" y="1" width="86" height="73" rx="5" />
                  <path d="M1 12h86" />
                  <rect x="26" y="4" width="36" height="5" rx="2.5" />
                  <rect x="8" y="18" width="72" height="18" rx="3" />
                  <rect x="8" y="41" width="33" height="14" rx="3" />
                  <rect x="47" y="41" width="33" height="14" rx="3" />
                </g>
                <g fill="currentColor">
                  <circle cx="7" cy="6.5" r="1.5" />
                  <circle cx="12" cy="6.5" r="1.5" />
                  <circle cx="17" cy="6.5" r="1.5" />
                  <rect x="8" y="60" width="50" height="3" rx="1.5" opacity="0.35" />
                  <rect x="8" y="66" width="34" height="3" rx="1.5" opacity="0.35" />
                </g>
                <g class="nr-cursor">
                  <path d="M0 0v11l3-2.6 2.2 4.8 2-.9-2.2-4.7H9.2Z" fill="#282c20" stroke="#fff" stroke-width="0.8" stroke-linejoin="round" />
                </g>
              </svg>

              <span class="nr-cta">
                <svg viewBox="0 0 10 10" aria-hidden="true">
                  <path v-if="tour.playing.value" d="M2 2h6v6H2Z" fill="currentColor" />
                  <path v-else d="M2.5 1.5v7l6-3.5Z" fill="currentColor" />
                </svg>
                <span class="nr-text">{{ tour.playing.value ? "Stop tour" : content.hero.tour.cta }}</span>
              </span>
            </button>

            <span class="nr-line" />

            <!-- Bottom half: PO badge opens the chat + voice assistant (silent while unavailable). -->
            <button
              type="button"
              class="nr-badge"
              :class="{ 'is-inert': !assistant.available.value }"
              :aria-expanded="assistant.available.value ? assistant.open.value : undefined"
              :aria-controls="assistant.available.value ? 'po-assistant' : undefined"
              :aria-label="assistant.available.value ? 'Chat or talk with Prime One' : 'Prime One'"
              @click="assistant.toggle"
            >
              <span class="nr-helmet">
                <PoReef state-machine="helmet-reef_play" />
              </span>
              <span class="nr-text nr-sub" v-html="content.hero.tour.sub" />
            </button>
          </div>
        </div>
      </section>
    </div>
    <div ref="tracker" class="hero-rive-tracker" aria-hidden="true" />
  </div>
</template>

<style scoped>
.sticky-track.home-hero {
  height: 200vh;
  position: relative;
  /* Transparent so the fixed WebGL lime + head shows through */
  background: transparent;
}

.sticky-item.home-hero {
  position: sticky;
  top: 0;
  height: 100svh;
  overflow: clip;
}

.s.home-hero {
  height: 100%;
}

.c.home-hero {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  max-width: none;
  min-height: 100svh;
  height: 100%;
  background: transparent;
}

/* Mount marker — actual WebGL is the fixed canvas behind overlays */
.gl-canvas {
  position: absolute;
  inset: 0;
  width: 100vw;
  height: 100svh;
  pointer-events: none;
}

.sticky-track.home-hero,
.hero-msg,
.hero-msg-logo,
.hero-signature {
}

/* Second 100vh of the track: drives the signature scrub. */
.hero-rive-tracker {
  position: absolute;
  top: 100vh;
  left: 0;
  width: 10px;
  height: 100vh;
  pointer-events: none;
}

/* White on the light hero (effectively invisible); reads once the page turns dark. */
.hero-msg {
  position: absolute;
  top: calc(var(--u) * 14.78);
  left: 50%;
  margin: 0;
  transform: translateX(-50%);
  color: #f4f4ed;
  font-family: var(--font-mona);
  font-size: calc(var(--u) * 0.625);
  font-variation-settings: "wdth" 100, "wght" 700;
  line-height: 1;
  text-transform: uppercase;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
}

.hero-msg-logo {
  position: absolute;
  top: calc(var(--u) * 11.25);
  left: 50%;
  width: calc(var(--u) * 1.875);
  height: calc(var(--u) * 2.1);
  margin-left: calc(var(--u) * -0.9375);
  object-fit: cover;
  opacity: 0;
  pointer-events: none;
}

.hero-signature {
  position: absolute;
  top: calc(var(--u) * 12.32);
  left: 50%;
  width: calc(var(--u) * 60);
  height: calc(var(--u) * 42.86);
  transform: translateX(-50%);
  pointer-events: none;
}

.hero-signature__img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  /* Soft-edged wipe: --p = 0 hides it, 1 shows all of it. */
  --edge: calc(var(--p) * 110% - 10%);
  mask-image: linear-gradient(90deg, #000 var(--edge), transparent calc(var(--edge) + 10%));
  -webkit-mask-image: linear-gradient(90deg, #000 var(--edge), transparent calc(var(--edge) + 10%));
}

/* Next-race card — reference metrics at 1440 px, 1u = 13.33 px. */
.home-hero-next-race-w {
  position: absolute;
  left: calc(var(--u) * 1.25);
  bottom: calc(var(--u) * 1.25);
  z-index: 10;
  width: calc(var(--u) * 7.44);
  height: calc(var(--u) * 15.25);
  color: #535450;
  text-decoration: none;
}

/* Hides from the bottom up as soon as the page scrolls (CSS transition, not scrubbed). */
.home-hero-next-race-w {
  clip-path: ellipse(100% 120% at 50% 0%);
  transition: clip-path 0.75s cubic-bezier(0.65, 0.05, 0, 1);
}

.home-hero-next-race-w.is-hidden {
  clip-path: ellipse(100% 0% at 50% 0%);
}

.home-hero-next-race-outline {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.nr-text {
  display: block;
  font-family: var(--font-mona);
  font-size: calc(var(--u) * 0.625);
  font-weight: 400;
  font-variation-settings: "wdth" 100, "wght" 700; /* reference eyebrow axes */
  line-height: 1;
  text-transform: uppercase;
  white-space: nowrap;
}

.nr-label {
  position: absolute;
  top: 0;
  left: 0;
}

/* Both halves are plain buttons laid over the outline. */
.nr-tour,
.nr-badge {
  position: absolute;
  left: 0;
  right: 0;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.nr-tour {
  top: 0;
  height: calc(var(--u) * 8.1);
}

.nr-badge {
  top: calc(var(--u) * 8.5);
  bottom: 0;
}

.nr-tour.is-inert,
.nr-badge.is-inert {
  cursor: default;
}

.nr-tour:focus-visible,
.nr-badge:focus-visible {
  outline: 2px solid #282c20;
  outline-offset: 2px;
  border-radius: 4px;
}

/* Mini browser where the circuit used to be. */
.nr-browser {
  position: absolute;
  top: calc(var(--u) * 1.78);
  left: calc(var(--u) * 0.97);
  width: calc(var(--u) * 5.5);
  height: calc(var(--u) * 4.7);
  overflow: visible;
}

.nr-hl {
  fill: #d2ff00;
  opacity: 0;
  animation: nr-hl 7.5s infinite;
}

.nr-hl--b {
  animation-delay: 2.5s;
}

.nr-hl--c {
  animation-delay: 5s;
}

@keyframes nr-hl {
  0%, 4% { opacity: 0; }
  10%, 30% { opacity: 1; }
  36%, 100% { opacity: 0; }
}

/* Cursor tip lands inside section A, then B, then C (in viewBox units). */
.nr-cursor {
  animation: nr-cursor 7.5s cubic-bezier(0.65, 0.05, 0, 1) infinite;
}

@keyframes nr-cursor {
  0%, 30% { transform: translate(58px, 24px); }
  36%, 63% { transform: translate(26px, 46px); }
  69%, 96% { transform: translate(66px, 46px); }
  100% { transform: translate(58px, 24px); }
}

/* Lime pill like the nav Call us button. */
.nr-cta {
  position: absolute;
  top: calc(var(--u) * 6.75);
  left: 50%;
  display: inline-flex;
  align-items: center;
  gap: calc(var(--u) * 0.3);
  height: calc(var(--u) * 1.25);
  padding: 0 calc(var(--u) * 0.55) 0 calc(var(--u) * 0.45);
  border-radius: 999px;
  background: #d2ff00;
  color: #282c20;
  translate: -50% 0;
  transition: scale 0.15s ease, box-shadow 0.15s ease;
}

.nr-cta svg {
  width: calc(var(--u) * 0.55);
  height: calc(var(--u) * 0.55);
}

.nr-tour:not(.is-inert):hover .nr-cta {
  box-shadow: 0 0 calc(var(--u) * 0.6) rgb(210 255 0 / 0.8);
}

.nr-tour:not(.is-inert):active .nr-cta {
  scale: 0.95;
}

.nr-line {
  position: absolute;
  top: calc(var(--u) * 8.3);
  left: calc(var(--u) * 0.74);
  width: calc(var(--u) * 5.95);
  height: calc(var(--u) * 0.0625);
  background-color: currentColor;
}

.nr-helmet {
  position: absolute;
  top: calc(var(--u) * 0.68);
  left: calc(var(--u) * 0.69);
  width: calc(var(--u) * 6.06);
  height: calc(var(--u) * 3.19);
}

.nr-sub {
  position: absolute;
  top: calc(var(--u) * 4.49);
  left: 0;
  right: 0;
  text-align: center;
}

@media (prefers-reduced-motion: reduce) {
  .nr-hl,
  .nr-cursor {
    animation: none;
  }

  .nr-hl--a {
    opacity: 1;
  }

  .nr-cursor {
    transform: translate(58px, 24px);
  }
}

@media (max-width: 767px) {
  .home-hero-next-race-w {
    display: none;
  }

  /* Reference ≤479 at 375 px: logo 16.55u, message 20u, signature 28.8 × 20.57u centred. */
  .hero-msg-logo {
    top: calc(var(--u) * 16.55);
  }

  .hero-msg {
    top: calc(var(--u) * 20);
    font-size: calc(var(--u) * 0.8);
  }

  .hero-signature {
    top: calc(50% - var(--u) * 10.285);
    width: calc(var(--u) * 28.8);
    height: calc(var(--u) * 20.57);
  }
}
</style>
