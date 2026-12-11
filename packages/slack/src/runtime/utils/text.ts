/** Escapes `&`, `<` and `>`, the characters Slack's mrkdwn reserves. Use it on any text a user or the database wrote. */
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Removes what would break out of a `<...|...>` link: the `|` and `>` delimiters. */
const linkPart = (text: string) => escape(text).replace(/\|/g, '¦')

/**
 * mrkdwn formatting helpers:
 *
 * ```ts
 * `${slackText.mention(userId)} starts ${slackText.date(shift.startsAt, '{date_short_pretty} {time}')} at ${slackText.escape(shift.place)}`
 * ```
 */
export const slackText = {
  escape,
  /** `<@U123>`: a user mention. */
  mention: (userId: string) => `<@${linkPart(userId)}>`,
  /** `<#C123>`: a channel link. */
  channel: (channelId: string) => `<#${linkPart(channelId)}>`,
  /** `<!subteam^S123>`: a user group mention. */
  group: (groupId: string) => `<!subteam^${linkPart(groupId)}>`,
  /** A link, with an optional label. Only `http(s)` and `mailto` URLs; anything else is shown as text. */
  link: (url: string, label?: string) => {
    if (!/^(?:https?:|mailto:)/i.test(url)) return escape(label ?? url)
    return label ? `<${linkPart(url)}|${linkPart(label)}>` : `<${linkPart(url)}>`
  },
  /**
   * A date in each reader's own time zone. `format` uses Slack's tokens (`{date_short_pretty}`, `{time}`, ...), and the
   * fallback is shown where Slack cannot format (notifications). `date` is a `Date`, epoch milliseconds or seconds.
   */
  date: (date: Date | number, format = '{date_short_pretty} {time}', fallback?: string) => {
    const ms = date instanceof Date ? date.getTime() : date < 1e12 ? date * 1000 : date
    const seconds = Math.floor(ms / 1000)
    return `<!date^${seconds}^${linkPart(format)}|${linkPart(fallback ?? new Date(ms).toISOString())}>`
  },
  bold: (text: string) => `*${escape(text)}*`,
  italic: (text: string) => `_${escape(text)}_`,
  code: (text: string) => `\`${escape(text).replace(/`/g, 'ˋ')}\``,
}
