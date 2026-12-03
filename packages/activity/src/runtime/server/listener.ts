import { defineActionListener } from '@frigear-nu/module-kit/server'
import { activityStore } from './utils/activity'

// Every recorded action (`recordAction` of `@frigear-nu/module-kit`) goes to `activityStore`, which keeps the feed's
// (`feed: true`) for the users they were about, or for their whole group when the catalogue shares them
// (`share: 'group'`). Registered as a `background` listener: it is stored after the response.
export default defineActionListener(action => activityStore(action))
