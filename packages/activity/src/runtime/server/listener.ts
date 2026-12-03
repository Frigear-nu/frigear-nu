import { defineActionListener } from '@frigear-nu/module-kit/server'
import { activityStore } from './utils/activity'

// Every recorded action (`recordAction` of `@frigear-nu/module-kit`) goes to `activityStore`: the shared ones
// (`feed: true`) with all their scopes, the others for their actor and the users they were about. Registered as a
// `background` listener: it is stored after the response.
export default defineActionListener(action => activityStore(action))
