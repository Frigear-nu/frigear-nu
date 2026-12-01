import { schema } from '@nuxthub/db'
import { defineSearchIndex } from '@frigear-nu/module-kit/server'
import { teamSearchText } from './utils/teams-search'

// `projects.searchText` for the `search:reindex` task, computed like on create and rename.
export default defineSearchIndex({
  table: schema.projects,
  columns: project => ({ searchText: teamSearchText(project.name) }),
})
