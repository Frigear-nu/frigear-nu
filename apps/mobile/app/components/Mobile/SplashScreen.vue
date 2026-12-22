<script setup lang="ts">
// The splash screen (replaces @frigear-nu/mobile's): the full Frigear logo at the centre, as on the native launch image,
// with a spinner below it once a start takes longer than usual. Logo and backgrounds are the launch image's
// (`assets/splash.png`, `assets/splash-dark.png`), on its light or dark background.
const config = useRuntimeConfig().public.mobile
const style = {
  '--splash-light': config.splashScreen.background.light,
  '--splash-dark': config.splashScreen.background.dark,
}
// iOS scales its launch image (`assets/splash.png`, 2732 px square, its logo 1100 px wide) until it covers the screen. The
// same size here, so the logo does not jump when this splash screen takes over.
const ios = useCapacitor().platform === 'ios'
</script>

<template>
  <div
    class="app-splash"
    :class="{ 'app-splash-ios': ios }"
    :style="style"
    role="status"
    aria-busy="true"
    :aria-label="config.appName"
  >
    <img
      src="/images/logo-light.png"
      alt=""
      class="app-splash-logo dark:hidden"
    >
    <img
      src="/images/logo-dark.png"
      alt=""
      class="app-splash-logo hidden dark:block"
    >
    <span class="app-splash-spinner" />
  </div>
</template>

<style scoped>
.app-splash {
  --logo-width: min(60vw, 280px);
  background: var(--splash-light);
}

:root.dark .app-splash {
  background: var(--splash-dark);
}

.app-splash-ios {
  --logo-width: calc(max(100vw, 100vh) * 1100 / 2732);
}

.app-splash-logo {
  position: absolute;
  top: 50%;
  left: 50%;
  width: var(--logo-width);
  max-width: none;
  transform: translate(-50%, -50%);
}

/* Not at once: a normal start is over before it would show. The logo is 1024 by 534. */
.app-splash-spinner {
  position: absolute;
  top: calc(50% + var(--logo-width) * 534 / 1024 / 2 + 2.5rem);
  left: calc(50% - 0.875rem);
  width: 1.75rem;
  height: 1.75rem;
  border: 3px solid color-mix(in srgb, currentColor 20%, transparent);
  border-top-color: currentColor;
  border-radius: 50%;
  color: #737373;
  opacity: 0;
  animation: app-splash-spin 0.9s linear infinite, app-splash-appear 0.3s ease-out 0.5s forwards;
}

@keyframes app-splash-spin {
  to { transform: rotate(360deg); }
}

@keyframes app-splash-appear {
  to { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .app-splash-spinner {
    animation-duration: 3s, 0.3s;
  }
}
</style>
