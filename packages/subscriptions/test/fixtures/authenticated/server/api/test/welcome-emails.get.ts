import { getWelcomeEmails } from '../../plugins/fake-stripe'

export default defineEventHandler(() => getWelcomeEmails())
