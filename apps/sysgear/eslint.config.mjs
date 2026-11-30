// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt(
  // Native projects: Gradle and Xcode copy the built web app (and Capacitor's bridge) into them.
  { ignores: ['android/**', 'ios/**', 'dist/**'] },
)
