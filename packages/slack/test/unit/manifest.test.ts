import { describe, expect, it } from 'vitest'
import { buildSlackManifest, SlackManifestError, toSlackManifestYaml } from '../../src/runtime/utils/manifest'
import { defineSlackAction, defineSlackAssistant, defineSlackCommand, defineSlackEvent, defineSlackMessage, defineSlackMiddleware, defineSlackOptions, defineSlackShortcut, defineSlackView } from '../../src/runtime/utils/define'

const noop = async () => undefined

describe('buildSlackManifest', () => {
  it('derives commands, events, scopes and URLs from the handlers', () => {
    const manifest = buildSlackManifest({
      appUrl: 'https://app.example/',
      handlers: [
        defineSlackCommand({ command: '/ping', description: 'Ping', handler: noop }),
        defineSlackCommand({ command: '/ops', subcommands: { list: { handler: noop } } }),
        defineSlackEvent({ event: 'app_home_opened', handler: noop }),
        defineSlackEvent({ event: 'reaction_added', handler: noop }),
      ],
      options: { name: 'Crew bot', scopes: ['users:read'] },
    })
    expect(manifest.display_information).toEqual({ name: 'Crew bot' })
    expect(manifest.features.bot_user).toEqual({ display_name: 'Crew bot', always_online: true })
    expect(manifest.features.slash_commands).toEqual([
      { command: '/ping', url: 'https://app.example/api/slack/events', description: 'Ping', should_escape: true },
      { command: '/ops', url: 'https://app.example/api/slack/events', description: '/ops', usage_hint: '[list|help]', should_escape: true },
    ])
    expect(manifest.features.app_home.home_tab_enabled).toBe(true)
    expect(manifest.features.app_home.messages_tab_read_only_enabled).toBe(true)
    expect(manifest.oauth_config.scopes.bot).toEqual(['chat:write', 'commands', 'im:write', 'reactions:read', 'users:read'])
    expect(manifest.oauth_config.redirect_urls).toBeUndefined()
    expect(manifest.settings.event_subscriptions).toEqual({
      request_url: 'https://app.example/api/slack/events',
      bot_events: ['app_home_opened', 'app_uninstalled', 'reaction_added', 'tokens_revoked'],
    })
    expect(manifest.settings.interactivity).toEqual({ is_enabled: false })
  })

  it('turns interactivity on for actions, views and shortcuts, and lists shortcuts', () => {
    for (const handler of [
      defineSlackAction({ actionId: 'a' }),
      defineSlackView({ callbackId: 'v' }),
      defineSlackShortcut({ callbackId: 's', name: 'Swap', description: 'Swap a shift', type: 'message' }),
    ]) {
      const manifest = buildSlackManifest({ appUrl: 'https://x.test', routeBase: '/slack', handlers: [handler] })
      expect(manifest.settings.interactivity).toEqual({ is_enabled: true, request_url: 'https://x.test/slack/events' })
    }
    const withShortcut = buildSlackManifest({ appUrl: 'https://x.test', handlers: [defineSlackShortcut({ callbackId: 's', name: 'Swap', description: 'Swap a shift' })] })
    expect(withShortcut.features.shortcuts).toEqual([{ name: 'Swap', type: 'global', callback_id: 's', description: 'Swap a shift' }])
    expect(withShortcut.oauth_config.scopes.bot).toContain('commands')
  })

  it('adds message events and history scopes, and makes the messages tab writable', () => {
    const manifest = buildSlackManifest({ appUrl: 'https://x.test', handlers: [defineSlackMessage({ in: ['im', 'mpim'], handler: noop })] })
    expect(manifest.settings.event_subscriptions.bot_events).toEqual(['app_uninstalled', 'message.im', 'message.mpim', 'tokens_revoked'])
    expect(manifest.oauth_config.scopes.bot).toEqual(['chat:write', 'im:history', 'im:write', 'mpim:history'])
    expect(manifest.features.app_home.messages_tab_read_only_enabled).toBe(false)
  })

  it('adds the options load URL for external selects, and nothing for middleware', () => {
    const manifest = buildSlackManifest({ appUrl: 'https://x.test', handlers: [defineSlackOptions({ actionId: 'p', ack: async () => ({ options: [] }) })] })
    expect(manifest.settings.interactivity).toEqual({ is_enabled: true, request_url: 'https://x.test/api/slack/events', message_menu_options_url: 'https://x.test/api/slack/events' })
    const plain = buildSlackManifest({ appUrl: 'https://x.test', handlers: [defineSlackMiddleware({ handler: noop }), defineSlackAction({ actionId: 'a' })] })
    expect(plain.settings.interactivity).toEqual({ is_enabled: true, request_url: 'https://x.test/api/slack/events' })
    expect(plain.oauth_config.scopes.bot).toEqual(['chat:write', 'im:write'])
  })

  it('adds the assistant view, its events and scopes, and makes the messages tab writable', () => {
    const manifest = buildSlackManifest({
      appUrl: 'https://x.test',
      options: { name: 'Crew bot', description: 'Shifts and tasks.' },
      handlers: [defineSlackAssistant({ suggestedPrompts: [{ title: 'Today', message: 'What is on today?' }], userMessage: noop })],
    })
    expect(manifest.features.assistant_view).toEqual({ assistant_description: 'Shifts and tasks.', suggested_prompts: [{ title: 'Today', message: 'What is on today?' }] })
    expect(manifest.settings.event_subscriptions.bot_events).toEqual(['app_uninstalled', 'assistant_thread_context_changed', 'assistant_thread_started', 'message.im', 'tokens_revoked'])
    expect(manifest.oauth_config.scopes.bot).toEqual(['assistant:write', 'chat:write', 'im:history', 'im:write'])
    expect(manifest.features.app_home.messages_tab_read_only_enabled).toBe(false)
    const described = buildSlackManifest({ appUrl: 'https://x.test', handlers: [defineSlackAssistant({ description: 'Ask me' })] })
    expect(described.features.assistant_view).toEqual({ assistant_description: 'Ask me' })
  })

  it('adds the OAuth redirect URL and user scopes in OAuth mode', () => {
    const manifest = buildSlackManifest({ appUrl: 'https://x.test', handlers: [], oauth: true, options: { userScopes: ['users:read'] } })
    expect(manifest.oauth_config.redirect_urls).toEqual(['https://x.test/api/slack/oauth_redirect'])
    expect(manifest.oauth_config.scopes.user).toEqual(['users:read'])
  })

  it('requires explicit scopes for unknown events and rejects duplicate commands', () => {
    expect(() => buildSlackManifest({ appUrl: 'https://x.test', handlers: [defineSlackEvent({ event: 'workflow_step_execute', handler: noop })] }))
      .toThrow(SlackManifestError)
    const ok = buildSlackManifest({ appUrl: 'https://x.test', handlers: [defineSlackEvent({ event: 'workflow_step_execute', scopes: ['workflow.steps:execute'], handler: noop })] })
    expect(ok.oauth_config.scopes.bot).toContain('workflow.steps:execute')
    try {
      buildSlackManifest({ appUrl: 'https://x.test', handlers: [defineSlackCommand({ command: '/a' }), defineSlackCommand({ command: '/a' })] })
      expect.unreachable()
    }
    catch (error) {
      expect((error as SlackManifestError).problems).toEqual(['The command /a is defined twice.'])
    }
  })

  it('asks for im:write always, so the DM helpers can open a DM', () => {
    const manifest = buildSlackManifest({ appUrl: 'https://x.test', handlers: [] })
    expect(manifest.oauth_config.scopes.bot).toEqual(['chat:write', 'im:write'])
  })

  it('asks for users:read with account linking or a user resolver, and the email with userEmails', () => {
    const scopes = (input: Partial<Parameters<typeof buildSlackManifest>[0]>) =>
      buildSlackManifest({ appUrl: 'https://x.test', handlers: [], ...input }).oauth_config.scopes.bot
    expect(scopes({ linking: true })).toEqual(['chat:write', 'im:write', 'users:read'])
    expect(scopes({ userResolver: true })).toEqual(['chat:write', 'im:write', 'users:read'])
    expect(scopes({ options: { userEmails: true } })).toEqual(['chat:write', 'im:write', 'users:read', 'users:read.email'])
    expect(scopes({ linking: true, userResolver: true, options: { userEmails: true, scopes: ['users:read'] } }))
      .toEqual(['chat:write', 'im:write', 'users:read', 'users:read.email'])
  })

  it('renders YAML Slack accepts', () => {
    const manifest = buildSlackManifest({ appUrl: 'https://x.test', handlers: [defineSlackCommand({ command: '/ping', description: 'Ping: now', handler: noop })], options: { name: 'yes' } })
    const yaml = toSlackManifestYaml(manifest)
    expect(yaml).toContain('display_information:\n  name: "yes"\n')
    expect(yaml).toContain('  slash_commands:\n    - command: /ping\n      url: https://x.test/api/slack/events\n      description: "Ping: now"\n      should_escape: true\n')
    expect(yaml).toContain('    bot_events:\n      - app_uninstalled\n      - tokens_revoked\n')
    expect(yaml).toContain('  interactivity:\n    is_enabled: false\n')
  })
})
