import { slackCalls } from '../../plugins/fake-slack'

export default defineEventHandler(() => slackCalls())
