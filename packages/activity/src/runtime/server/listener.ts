import { defineActionListener } from '@frigear-nu/module-kit/server'
import { activityStore } from './utils/activity'

// Every recorded action (`recordAction` of `@frigear-nu/module-kit`) whose catalogue entry has `feed: true` becomes an
// entry of the feed, with its scopes. Registered as a `background` listener: it is stored after the response.
export default defineActionListener(action => activityStore(action))
