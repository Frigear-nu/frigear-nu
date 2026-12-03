import { getPaymentAlerts } from '../../plugins/fake-stripe'

export default defineEventHandler(() => getPaymentAlerts())
