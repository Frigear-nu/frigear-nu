import { appId, iosBundleId } from '../../identity'

let registered = false

/**
 * Push to this phone (`@capacitor/push-notifications`: FCM on Android, APNs on iOS), registered with the server
 * (`POST /api/sms/device/push`). A push "Messages waiting" (`data.type: 'sms.outbox'`, sent by `@frigear-nu/sms` when
 * the queue fills) wakes the Android gateway, or on iOS offers the assisted send. Only in builds with
 * `NUXT_PUBLIC_SYSGEAR_PUSH=true`: Android needs the Firebase project's `google-services.json` in `android/app/`, iOS
 * the push capability.
 */
export function usePushWake() {
  const device = useDevice()
  const gateway = useGateway()
  const toast = useToast()
  const { $i18n } = useNuxtApp()
  const { isNative, isIos } = useCapacitor()
  const enabled = !!useRuntimeConfig().public.sysgear?.push && isNative

  async function register() {
    if (!enabled || registered || !device.paired.value) return
    registered = true
    const devicePlatform = isIos ? 'ios' : 'android'
    const { PushNotifications } = await import('@capacitor/push-notifications')
    const permission = await PushNotifications.requestPermissions()
    if (permission.receive !== 'granted') return

    const isOutbox = (data: unknown) => (data as { type?: string } | undefined)?.type === 'sms.outbox'

    await PushNotifications.addListener('registration', ({ value }) => {
      void device.registerPush({ platform: devicePlatform, token: value, provider: isIos ? 'apns' : 'fcm', appId: isIos ? iosBundleId : appId, locale: $i18n.locale.value })
        .catch(error => console.warn('[sysgear] the push token was not saved', error))
    })
    await PushNotifications.addListener('pushNotificationReceived', (notification) => {
      if (!isOutbox(notification.data)) return
      if (gateway.mode === 'native') return void gateway.wake()
      toast.add({
        title: $i18n.t('app.push.waiting'),
        icon: 'i-lucide-message-square-more',
        actions: [{ label: $i18n.t('app.status.sendWaiting'), onClick: () => void gateway.sendWaiting() }],
      })
    })
    await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
      if (!isOutbox(notification.data)) return
      if (gateway.mode === 'native') void gateway.wake()
      else void gateway.sendWaiting()
    })
    await PushNotifications.register()
  }

  return { enabled, register }
}
