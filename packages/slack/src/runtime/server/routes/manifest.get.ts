import { apiError } from '@frigear-nu/module-kit/server'
import { slackRequestOrigin } from '../request'
import { slackManifestFor, useSlackConfig } from '../app'
import { SlackManifestError, toSlackManifestYaml } from '../../utils/manifest'

// The Slack app manifest built from the handlers (JSON, or YAML with `?format=yaml`). Registered in development, or
// with `slack.manifestRoute`. It holds no secrets: commands, events, scopes and URLs.
export default defineEventHandler((event) => {
  const config = useSlackConfig()
  const format = getQuery(event).format
  try {
    const manifest = slackManifestFor(slackRequestOrigin(event, config), config)
    if (format === 'yaml') {
      setResponseHeader(event, 'content-type', 'text/yaml; charset=utf-8')
      return toSlackManifestYaml(manifest)
    }
    return manifest
  }
  catch (error) {
    if (error instanceof SlackManifestError) throw apiError(500, 'slack_manifest_incomplete', error.message, { problems: error.problems })
    throw error
  }
})
