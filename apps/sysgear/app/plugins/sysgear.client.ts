import { App } from '@capacitor/app'
import { Preferences } from '@capacitor/preferences'

// On start: the stored pairing, the saved language, a stray admin sign-in signed out, the Android gateway (re)started,
// push registered when the build has it. On resume: a heartbeat and a claim.
export default defineNuxtPlugin({
  name: 'sysgear',
  async setup(nuxtApp) {
    const device = useDevice()
    const { isNative } = useCapacitor()

    await device.load()

    const language = (await Preferences.get({ key: 'sysgear.locale' }).catch(() => ({ value: null }))).value
    if (language === 'da' || language === 'en') await nuxtApp.$i18n.setLocale(language)

    nuxtApp.hook('app:mounted', () => {
      // An admin sign-in is only for one call (pair, unlock). One still here was left by a crash or a closed app.
      if (!useRouter().currentRoute.value.query.admin) void nuxtApp.runWithContext(() => useAdminSignIn().forget())
      if (device.paired.value) void nuxtApp.runWithContext(() => useSysgearStart())
    })

    if (isNative) {
      void App.addListener('resume', () => {
        if (!device.paired.value) return
        void device.heartbeat().catch(() => undefined)
        void nuxtApp.runWithContext(() => useGateway().wake())
      })
    }
  },
})
