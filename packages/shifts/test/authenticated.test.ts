import { fileURLToPath } from 'node:url'
import { rm } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetch, setup } from '@nuxt/test-utils/e2e'
import { apiClient, expectApiError } from '@frigear-nu/module-kit/testing'
import type { ApiMethod } from '@frigear-nu/module-kit/testing'
import { authApi } from '@frigear-nu/auth/api'
import { operationsApi } from '@frigear-nu/operations/api'
import { teamsApi } from '@frigear-nu/teams/api'
import { crewApi } from '@frigear-nu/crew/api'
import { preferencesApi } from '@frigear-nu/preferences/api'
import { shiftsApi } from '../src/runtime/utils/api'
import { dayKey } from '@frigear-nu/module-kit/time'
import { addBulkAssignments, addBulkMembers, setMemberStatus, getEmailsTo, getHooks, getSmsTo, registerUser, optInSms, registerDevice, runCloseShifts, runReminders, setChannels, setLocale, setUserLocale, setPhone, setStationKey, stationToken } from './helpers'

type Session = Awaited<ReturnType<typeof registerUser>>
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely typed JSON responses
type Json = Record<string, any>

const json = (cookie: string | undefined, method: ApiMethod, path: string, body?: unknown) => apiClient({ cookie }).fetch(method, path, body)
const ok = async (response: Response) => {
  expect(response.status, await response.clone().text()).toBeLessThan(300)
  return response.status === 204 ? {} as Json : response.json() as Promise<Json>
}

let counter = 0
const HOUR = 3_600_000
const iso = (offset: number) => new Date(Date.now() + offset).toISOString()

async function createToken(cookie: string, scopes: string[]) {
  const response = await fetch(authApi.me.tokens, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name: 'test', scopes }),
  })
  expect(response.status, await response.clone().text()).toBeLessThan(300)
  return (await response.json() as { token: string }).token
}

describe('shifts (authenticated, database-backed)', async () => {
  const rootDir = fileURLToPath(new URL('./fixtures/authenticated', import.meta.url))
  const dataDir = fileURLToPath(new URL('./fixtures/authenticated/.data', import.meta.url))
  await rm(dataDir, { recursive: true, force: true })
  afterAll(() => rm(dataDir, { recursive: true, force: true }))

  await setup({ rootDir, dev: true, serverStartTimeout: 240_000, setupTimeout: 300_000 })

  let staff: Session
  const user = (name: string, domain = 'example.com') => registerUser(name, `${name.toLowerCase()}${++counter}@${domain}`)

  beforeAll(async () => {
    staff = await registerUser('Staff', 'staff@staff.test')
  })

  // --- Fixtures through the real routes: operations, teams (members added by hand hold an explicit role) -------------
  const createOperation = async (): Promise<Json> => ok(await json(staff.cookie, 'POST', operationsApi.admin.operations, {
    slug: `operation-${++counter}`,
    name: { en: `Operation ${counter}` },
    startsAt: '2027-06-27T10:00:00.000Z',
    public: false,
  }))
  const createTeam = async (operationId: string, name = `Bar ${++counter}`): Promise<Json> => ok(await json(staff.cookie, 'POST', teamsApi.admin.teams, {
    ownerType: 'operation',
    ownerId: operationId,
    kind: 'bar',
    name,
  }))
  const addMember = async (teamId: string, who: Session, role = 'volunteer') => ok(await json(staff.cookie, 'POST', teamsApi.admin.members(teamId), { userId: who.id, role }))
  const createSchedule = async (operationId: string, body: Json = {}): Promise<Json> => ok(await json(staff.cookie, 'POST', shiftsApi.admin.schedules, {
    operationId,
    name: { en: `Schedule ${++counter}` },
    ...body,
  }))
  const bulk = async (scheduleId: string, body: Json): Promise<Json[]> => ok(await json(staff.cookie, 'POST', shiftsApi.admin.bulk(scheduleId), body)) as unknown as Promise<Json[]>
  const publish = async (scheduleId: string) => ok(await json(staff.cookie, 'POST', shiftsApi.admin.publish(scheduleId)))
  const assign = (shiftId: string, who: Session, body: Json = {}) => json(staff.cookie, 'POST', shiftsApi.admin.assignments(shiftId), { userId: who.id, ...body })
  const assigned = async (shiftId: string, who: Session, body: Json = {}): Promise<Json> => ok(await assign(shiftId, who, body))
  const patchShift = async (shiftId: string, body: Json) => ok(await json(staff.cookie, 'PATCH', shiftsApi.admin.shift(shiftId), body))
  const myShifts = async (who: Session): Promise<Json[]> => ok(await json(who.cookie, 'GET', shiftsApi.me.shifts)) as unknown as Promise<Json[]>
  const assignmentOf = async (who: Session, shiftId: string): Promise<Json | undefined> => (await myShifts(who)).find(item => item.shift.id === shiftId)

  type Setup = { op: Json, team: Json, schedule: Json, shifts: Json[] }
  /** An operation with a team and a schedule of two shifts on one day in 2027 (10:00–14:00 and 18:00–22:00 local). */
  async function newSetup(schedule: Json = {}, options: { publish?: boolean } = {}): Promise<Setup> {
    const op = await createOperation()
    const team = await createTeam(op.id)
    const created = await createSchedule(op.id, schedule)
    const shifts = await bulk(created.id, { teamId: team.id, days: ['2027-06-28'], slots: [{ start: '10:00', end: '14:00' }, { start: '18:00', end: '22:00' }] })
    if (options.publish !== false) await publish(created.id)
    return { op, team, schedule: created, shifts }
  }

  it('enforces operation length limits on new shifts and rescheduling', async () => {
    const { op, team, schedule, shifts } = await newSetup({}, { publish: false })
    const url = shiftsApi.admin.lengthRule(op.id)
    expect(await ok(await json(staff.cookie, 'GET', url))).toEqual({ minShiftMinutes: null, maxShiftMinutes: null })
    const rule = { minShiftMinutes: 480, maxShiftMinutes: 720 }
    expect((await json((await user('RuleReader')).cookie, 'PUT', url, rule)).status).toBe(403)
    expect((await json(staff.cookie, 'PUT', url, { ...rule, maxShiftMinutes: 60 })).status).toBe(400)
    expect(await ok(await json(staff.cookie, 'PUT', url, rule))).toEqual(rule)
    const body = { teamId: team.id, days: ['2027-06-29'], slots: [{ start: '08:00', end: '16:00' }] }
    const invalid = await json(staff.cookie, 'POST', shiftsApi.admin.bulk(schedule.id), { ...body, slots: [...body.slots, { start: '19:00', end: '20:00' }] })
    await expectApiError(Promise.resolve(invalid), 409, 'shift_length_out_of_range')
    expect(await ok(await json(staff.cookie, 'GET', shiftsApi.admin.shifts(schedule.id)))).toHaveLength(2)
    const target = await createSchedule(op.id)
    await ok(await json(staff.cookie, 'POST', shiftsApi.admin.roles(schedule.id), { teamId: team.id, teamRole: 'lead', name: { en: 'Lead' } }))
    await expectApiError(json(staff.cookie, 'POST', shiftsApi.admin.copyFrom(target.id), { scheduleId: schedule.id, offsetDays: 7 }), 409, 'shift_length_out_of_range')
    expect(await ok(await json(staff.cookie, 'GET', shiftsApi.admin.roles(target.id)))).toHaveLength(0)
    expect(await bulk(schedule.id, body)).toHaveLength(1)
    expect((await json(staff.cookie, 'PATCH', shiftsApi.admin.shift(shifts[0]!.id), {
      endsAt: new Date(new Date(shifts[0]!.startsAt).getTime() + 13 * HOUR).toISOString(),
    })).status).toBe(409)
    await ok(await json(staff.cookie, 'PUT', url, { minShiftMinutes: null, maxShiftMinutes: null }))
    expect(await bulk(schedule.id, { ...body, slots: [{ start: '09:00', end: '10:00' }] })).toHaveLength(1)
  })

  describe('who takes part (crew\'s one rule)', () => {
    // A member added in Teams and an approved crew member (added in Crew) both take part; a membership that does not grant
    // (pending in Teams) does not. Every shifts surface follows the same rule.
    it('treats a teams-added member and a crew-added approved member alike: candidates, assignment, my shifts, swaps and broadcasts', async () => {
      const setup = await newSetup()
      const [viaTeams, viaCrew, pending] = await Promise.all([user('Rteams'), user('Rcrew'), user('Rpending')])
      await addMember(setup.team.id, viaTeams)
      expect((await json(staff.cookie, 'POST', crewApi.admin.addMember(setup.op.id), { userId: viaCrew.id, teamId: setup.team.id })).status).toBe(201)
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.members(setup.team.id), { userId: pending.id, role: 'volunteer', status: 'pending' }))

      // The candidates list, and eligibility when staff assign.
      const candidates = await ok(await json(staff.cookie, 'GET', shiftsApi.admin.candidates(setup.shifts[0]!.id))) as unknown as Json[]
      expect(candidates.map(item => item.userId).sort()).toEqual([viaTeams.id, viaCrew.id].sort())
      expect(candidates.every(item => item.eligible)).toBe(true)
      await assigned(setup.shifts[0]!.id, viaTeams)
      await assigned(setup.shifts[1]!.id, viaCrew)
      await expectApiError(assign(setup.shifts[1]!.id, pending), 409, 'not_eligible')

      // My shifts.
      expect((await myShifts(viaTeams)).map(item => item.shift.id)).toEqual([setup.shifts[0]!.id])
      expect((await myShifts(viaCrew)).map(item => item.shift.id)).toEqual([setup.shifts[1]!.id])

      // Swaps: an open swap of one is offered to the other (the open shifts they can take); not to a pending member.
      const swap = await ok(await json(viaTeams.cookie, 'POST', shiftsApi.me.swap((await assignmentOf(viaTeams, setup.shifts[0]!.id))!.assignment.id)))
      expect((await ok(await json(viaCrew.cookie, 'GET', shiftsApi.swaps)) as unknown as Json[]).map(item => item.id)).toContain(swap.id)
      expect((await ok(await json(pending.cookie, 'GET', shiftsApi.swaps)) as unknown as Json[]).map(item => item.id)).not.toContain(swap.id)
      const crewSwap = await ok(await json(viaCrew.cookie, 'POST', shiftsApi.me.swap((await assignmentOf(viaCrew, setup.shifts[1]!.id))!.assignment.id)))
      expect((await ok(await json(viaTeams.cookie, 'GET', shiftsApi.swaps)) as unknown as Json[]).map(item => item.id)).toContain(crewSwap.id)

      // Broadcast recipients: both, never the pending member.
      const sent = await ok(await json(staff.cookie, 'POST', shiftsApi.admin.broadcasts, { operationId: setup.op.id, audience: {}, subject: { en: `Rule ${counter}` }, message: { en: 'Hello' } }))
      expect(sent).toMatchObject({ recipientCount: 2 })
      for (const who of [viaTeams, viaCrew]) {
        expect((await getEmailsTo(who.email)).some(email => email.template?.name === 'shifts-broadcast')).toBe(true)
      }
      expect((await getEmailsTo(pending.email)).some(email => email.template?.name === 'shifts-broadcast')).toBe(false)
    })
  })

  describe('schedules and shifts', () => {
    it('creates shifts in bulk at the local times of the time zone, night slots ending the next day', async () => {
      const op = await createOperation()
      const team = await createTeam(op.id)
      const schedule = await createSchedule(op.id)
      expect(schedule).toMatchObject({ status: 'draft', coverage: 'flexible', handover: 'both', approval: 'peer', operationId: op.id })
      const created = await bulk(schedule.id, { teamId: team.id, days: ['2027-01-15', '2027-06-28'], slots: [{ start: '10:00', end: '16:00' }, { start: '22:00', end: '04:00' }] })
      expect(created.map(shift => [shift.startsAt, shift.endsAt])).toEqual([
        ['2027-01-15T09:00:00.000Z', '2027-01-15T15:00:00.000Z'],
        ['2027-01-15T21:00:00.000Z', '2027-01-16T03:00:00.000Z'],
        ['2027-06-28T08:00:00.000Z', '2027-06-28T14:00:00.000Z'],
        ['2027-06-28T20:00:00.000Z', '2027-06-29T02:00:00.000Z'],
      ])
      const hooks = (await getHooks()).filter(hook => hook.name === 'shift:created' && hook.scheduleId === schedule.id)
      expect(hooks).toHaveLength(4)
      // A team of another operation is refused.
      const other = await createTeam((await createOperation()).id)
      expect((await json(staff.cookie, 'POST', shiftsApi.admin.bulk(schedule.id), { teamId: other.id, days: ['2027-06-28'], slots: [{ start: '10:00', end: '12:00' }] })).status).toBe(400)
      // Only staff manage schedules.
      const volunteer = await user('Vera')
      expect((await json(volunteer.cookie, 'POST', shiftsApi.admin.schedules, { operationId: op.id, name: 'x' })).status).toBe(403)
    })

    it('copies roles and shifts from another schedule, moved by days, and maps teams of another operation by name', async () => {
      const source = await newSetup({}, { publish: false })
      await ok(await json(staff.cookie, 'POST', shiftsApi.admin.roles(source.schedule.id), { teamId: source.team.id, teamRole: 'lead', name: { en: 'Lead' } }))
      const sameOp = await createSchedule(source.op.id)
      const copied = await ok(await json(staff.cookie, 'POST', shiftsApi.admin.copyFrom(sameOp.id), { scheduleId: source.schedule.id, offsetDays: 7 }))
      expect(copied).toMatchObject({ roles: 1, shifts: 2, skippedTeamIds: [] })
      const shifts = await ok(await json(staff.cookie, 'GET', shiftsApi.admin.shifts(sameOp.id))) as unknown as Json[]
      expect(shifts.map(shift => shift.startsAt)).toEqual(['2027-07-05T08:00:00.000Z', '2027-07-05T16:00:00.000Z'])
      expect(shifts.every(shift => shift.assignees.length === 0)).toBe(true)

      // Another operation: the team "Bar" maps by name, an unmatched team is skipped.
      const next = await createOperation()
      await createTeam(next.id, source.team.name.en ?? source.team.name)
      const lonely = await createTeam(source.op.id, `Lonely ${++counter}`)
      await bulk(source.schedule.id, { teamId: lonely.id, days: ['2027-06-29'], slots: [{ start: '10:00', end: '12:00' }] })
      const target = await createSchedule(next.id)
      const across = await ok(await json(staff.cookie, 'POST', shiftsApi.admin.copyFrom(target.id), { scheduleId: source.schedule.id, offsetDays: 364 }))
      expect(across).toMatchObject({ roles: 1, shifts: 2, skippedTeamIds: [lonely.id] })
    })

    it('keeps drafts from volunteers and shows published schedules', async () => {
      const setup = await newSetup({}, { publish: false })
      const ann = await user('Ann')
      await addMember(setup.team.id, ann)
      const result = await assigned(setup.shifts[0]!.id, ann)
      expect(await myShifts(ann)).toEqual([])
      expect((await json(ann.cookie, 'GET', shiftsApi.me.shift(result.assignment.id))).status).toBe(404)

      await publish(setup.schedule.id)
      // Publishing again is a no-op and fires once.
      await publish(setup.schedule.id)
      expect((await getHooks()).filter(hook => hook.name === 'schedule:published' && hook.scheduleId === setup.schedule.id)).toHaveLength(1)
      const mine = await myShifts(ann)
      expect(mine).toHaveLength(1)
      expect(mine[0]).toMatchObject({ shift: { id: setup.shifts[0]!.id }, assignment: { status: 'assigned', userId: ann.id }, operationId: setup.op.id, swap: null })
      expect(mine[0]!.assignment.checkInCode).toBeUndefined()
      const detail = await ok(await json(ann.cookie, 'GET', shiftsApi.me.shift(result.assignment.id)))
      expect(detail).toMatchObject({ settings: { coverage: 'flexible', handover: 'both', approval: 'peer' }, swapDetail: null, leadsOnDuty: [] })
      // Somebody else's assignment is not found under my own routes.
      const bo = await user('Bo')
      expect((await json(bo.cookie, 'GET', shiftsApi.me.shift(result.assignment.id))).status).toBe(404)
    })
  })

  describe('assignment', () => {
    it('needs an explicit role on the team that meets the shift role; mapped-only people are not assignable', async () => {
      const setup = await newSetup()
      const role = await ok(await json(staff.cookie, 'POST', shiftsApi.admin.roles(setup.schedule.id), { teamId: setup.team.id, teamRole: 'lead', name: 'Lead' }))
      const outsider = await user('Out')
      await expectApiError(assign(setup.shifts[0]!.id, outsider), 409, 'not_eligible')

      const volunteer = await user('Vol')
      await addMember(setup.team.id, volunteer, 'volunteer')
      await ok(await assign(setup.shifts[0]!.id, volunteer))
      const low = await assign(setup.shifts[1]!.id, volunteer, { shiftRoleId: role.id })
      await expectApiError(Promise.resolve(low), 409, 'not_eligible')

      const lead = await user('Lead')
      await addMember(setup.team.id, lead, 'lead')
      expect((await assigned(setup.shifts[1]!.id, lead, { shiftRoleId: role.id })).assignment).toMatchObject({ shiftRoleId: role.id, status: 'assigned' })

      // A global supervisor is a mapped lead on the team through a rule, without a membership row: not assignable.
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.mappings, { ownerType: 'operation', ownerId: setup.op.id, teamId: setup.team.id, match: { role: 'supervisor' }, teamRole: 'lead' }))
      const mapped = await user('Mapped', 'bar.test')
      await expectApiError(assign(setup.shifts[1]!.id, mapped), 409, 'not_eligible')
      // Twice on the same shift is refused.
      await expectApiError(assign(setup.shifts[0]!.id, volunteer), 409, 'already_assigned')
      // The candidates list shows the members with their eligibility.
      const candidates = await ok(await json(staff.cookie, 'GET', `${shiftsApi.admin.candidates(setup.shifts[1]!.id)}`)) as unknown as Json[]
      expect(candidates.map(item => item.userId).sort()).toEqual([volunteer.id, lead.id].sort())
      expect(candidates.find(item => item.userId === lead.id)).toMatchObject({ eligible: false, reason: 'assigned' })
    })

    it('refuses a full shift unless forced, and never overfills it when two assign at once', async () => {
      const setup = await newSetup({ maxPerShift: 1 })
      const [a, b, c, d] = await Promise.all([user('Ca'), user('Cb'), user('Cc'), user('Cd')])
      for (const who of [a, b, c, d]) await addMember(setup.team.id, who)
      await assigned(setup.shifts[0]!.id, a)
      await expectApiError(assign(setup.shifts[0]!.id, b), 409, 'shift_full')
      const forced = await assigned(setup.shifts[0]!.id, b, { force: true })
      expect(forced.warnings.map((warning: Json) => warning.code)).toContain('shift_full')

      const results = await Promise.all([assign(setup.shifts[1]!.id, c), assign(setup.shifts[1]!.id, d)])
      expect(results.map(response => response.status).sort()).toEqual([201, 409])
      const shifts = await ok(await json(staff.cookie, 'GET', shiftsApi.admin.shifts(setup.schedule.id))) as unknown as Json[]
      expect(shifts.find(shift => shift.id === setup.shifts[1]!.id)!.filled).toBe(1)
    })

    it('answers the guards as warnings to staff', async () => {
      const setup = await newSetup({ guards: { maxShiftsPerDay: 1, minRestHours: 6 }, minPerShift: 2 })
      const ann = await user('Gann')
      await addMember(setup.team.id, ann)
      const first = await assigned(setup.shifts[0]!.id, ann)
      expect(first.warnings.map((warning: Json) => warning.code)).toEqual(['below_min'])
      const second = await assigned(setup.shifts[1]!.id, ann)
      expect(second.warnings.map((warning: Json) => warning.code).sort()).toEqual(['below_min', 'max_shifts_per_day', 'min_rest'])
      // An overlapping shift always warns.
      const [overlap] = await bulk(setup.schedule.id, { teamId: setup.team.id, days: ['2027-06-28'], slots: [{ start: '12:00', end: '15:00' }] })
      expect((await assigned(overlap!.id, ann)).warnings.map((warning: Json) => warning.code)).toContain('overlap')
      expect((await getHooks()).filter(hook => hook.name === 'assignment:changed' && hook.userId === ann.id && hook.previousStatus === null)).toHaveLength(3)
    })
  })

  describe('swaps', () => {
    it('trades between volunteers: every offer gives a shift back, accepting one completes and supersedes the rest', async () => {
      const setup = await newSetup()
      const [ann, bo, cy] = await Promise.all([user('Ann'), user('Bo'), user('Cy')])
      for (const who of [ann, bo, cy]) await addMember(setup.team.id, who)
      const [cyDay] = await bulk(setup.schedule.id, { teamId: setup.team.id, days: ['2027-07-01'], slots: [{ start: '10:00', end: '14:00' }] })
      const annShift = await assigned(setup.shifts[0]!.id, ann)
      const boShift = await assigned(setup.shifts[1]!.id, bo)
      const cyShift = await assigned(cyDay!.id, cy)

      const swap = await ok(await json(ann.cookie, 'POST', shiftsApi.me.swap(annShift.assignment.id), { kind: 'trade' }))
      expect(swap).toMatchObject({ status: 'open', kind: 'trade', assignmentId: annShift.assignment.id, owner: { userId: ann.id }, wantedAssignmentId: null })
      // Opening again answers the same swap.
      expect((await ok(await json(ann.cookie, 'POST', shiftsApi.me.swap(annShift.assignment.id)))).id).toBe(swap.id)
      // The owner does not see their own swap in the marketplace; Bo and Cy do.
      expect((await ok(await json(ann.cookie, 'GET', shiftsApi.swaps)) as unknown as Json[]).find(item => item.id === swap.id)).toBeUndefined()
      expect((await ok(await json(bo.cookie, 'GET', shiftsApi.swaps)) as unknown as Json[]).find(item => item.id === swap.id)).toMatchObject({ myOffer: null })

      const boOffer = await ok(await json(bo.cookie, 'POST', shiftsApi.offers(swap.id), { assignmentId: boShift.assignment.id }))
      expect(boOffer).toMatchObject({ status: 'offered', userId: bo.id, offeredAssignmentId: boShift.assignment.id })
      await expectApiError(json(bo.cookie, 'POST', shiftsApi.offers(swap.id), { assignmentId: boShift.assignment.id }), 409, 'offer_exists')
      // Offering somebody else's assignment is not found; a trade without a shift in return is refused.
      await expectApiError(json(cy.cookie, 'POST', shiftsApi.offers(swap.id), { assignmentId: boShift.assignment.id }), 404)
      await expectApiError(json(cy.cookie, 'POST', shiftsApi.offers(swap.id), {}), 409, 'handover_not_allowed')
      const cyOffer = await ok(await json(cy.cookie, 'POST', shiftsApi.offers(swap.id), { assignmentId: cyShift.assignment.id }))
      const offered = (await getEmailsTo(ann.email)).filter(email => email.template?.name === 'shifts-swap-offered')
      expect(offered).toHaveLength(2)
      // A trade email names both shifts.
      expect(offered[0]!.template!.props).toMatchObject({ trade: true })
      expect(offered[0]!.text).toMatch(/their shift on .+ for your shift on /)

      // Only the owner accepts.
      expect((await json(cy.cookie, 'POST', shiftsApi.acceptOffer(swap.id, boOffer.id))).status).toBe(403)
      const done = await ok(await json(ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, boOffer.id)))
      expect(done).toMatchObject({ status: 'completed' })
      expect(done.offers.find((offer: Json) => offer.id === cyOffer.id)).toMatchObject({ status: 'superseded' })

      // The two shifts changed hands.
      expect(await assignmentOf(ann, setup.shifts[1]!.id)).toMatchObject({ assignment: { id: boShift.assignment.id } })
      expect(await assignmentOf(bo, setup.shifts[0]!.id)).toMatchObject({ assignment: { id: annShift.assignment.id } })
      expect(await assignmentOf(ann, setup.shifts[0]!.id)).toBeUndefined()
      const hooks = (await getHooks()).filter(hook => hook.swapId === swap.id)
      expect(hooks.map(hook => hook.name)).toEqual(['swap:offered', 'swap:offered', 'swap:accepted', 'swap:completed'])
      expect(hooks.every(hook => hook.kind === 'trade')).toBe(true)
      // Each person holds as many shifts as before.
      expect((await myShifts(ann)).length).toBe(1)
      expect((await myShifts(bo)).length).toBe(1)
      expect((await myShifts(cy)).length).toBe(1)
      const moves = (await getHooks()).filter(hook => hook.name === 'assignment:changed' && (hook.assignmentId === annShift.assignment.id || hook.assignmentId === boShift.assignment.id) && hook.previousUserId !== null && hook.previousUserId !== hook.userId)
      expect(moves.map(hook => [hook.previousUserId, hook.userId])).toEqual([[ann.id, bo.id], [bo.id, ann.id]])
      // Peer mode: only the completed email, no separate "accepted" one; no site origin is configured, so no link.
      const boEmails = (await getEmailsTo(bo.email)).map(email => email.template?.name)
      expect(boEmails).toContain('shifts-swap-completed')
      expect(boEmails).not.toContain('shifts-swap-accepted')
      expect((await getEmailsTo(ann.email)).find(email => email.template?.name === 'shifts-swap-offered')!.template!.props!.url).toBeNull()
      expect((await getEmailsTo(ann.email)).map(email => email.template?.name)).toContain('shifts-swap-completed')
    })

    it('hands a released shift over, and lets the owner reject and withdraw', async () => {
      const setup = await newSetup()
      const [ann, bo, cy] = await Promise.all([user('Han'), user('Hbo'), user('Hcy')])
      for (const who of [ann, bo, cy]) await addMember(setup.team.id, who)
      const annShift = await assigned(setup.shifts[0]!.id, ann)
      const boShift = await assigned(setup.shifts[1]!.id, bo)
      // `handover: 'both'`: a swap opened without a kind is a release.
      const swap = await ok(await json(ann.cookie, 'POST', shiftsApi.me.swap(annShift.assignment.id)))
      expect(swap).toMatchObject({ kind: 'release' })
      // A release takes nothing in return.
      await expectApiError(json(bo.cookie, 'POST', shiftsApi.offers(swap.id), { assignmentId: boShift.assignment.id }), 400)
      const boOffer = await ok(await json(bo.cookie, 'POST', shiftsApi.offers(swap.id), {}))
      await ok(await json(ann.cookie, 'POST', shiftsApi.rejectOffer(swap.id, boOffer.id)))
      expect((await getEmailsTo(bo.email)).map(email => email.template?.name)).toContain('shifts-swap-rejected')
      // With no offer waiting the swap is open again.
      expect((await ok(await json(ann.cookie, 'GET', shiftsApi.me.shift(annShift.assignment.id)))).swapDetail).toMatchObject({ status: 'open' })
      const cyOffer = await ok(await json(cy.cookie, 'POST', shiftsApi.offers(swap.id), {}))
      // The offerer withdraws, then offers again.
      await ok(await json(cy.cookie, 'DELETE', shiftsApi.offer(swap.id, cyOffer.id)))
      expect((await json(bo.cookie, 'DELETE', shiftsApi.offer(swap.id, cyOffer.id))).status).toBe(403)
      const again = await ok(await json(cy.cookie, 'POST', shiftsApi.offers(swap.id), {}))
      await ok(await json(ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, again.id)))
      expect(await assignmentOf(cy, setup.shifts[0]!.id)).toMatchObject({ assignment: { id: annShift.assignment.id, status: 'assigned' } })
      expect(await myShifts(ann)).toEqual([])

      // Withdrawing a swap cancels it.
      const cyAssignment = (await assignmentOf(cy, setup.shifts[0]!.id))!
      const second = await ok(await json(cy.cookie, 'POST', shiftsApi.me.swap(cyAssignment.assignment.id)))
      await ok(await json(cy.cookie, 'DELETE', shiftsApi.me.swap(cyAssignment.assignment.id)))
      await expectApiError(json(bo.cookie, 'POST', shiftsApi.offers(second.id), {}), 409, 'swap_closed')
    })

    it('waits for a lead or staff with approval "lead"', async () => {
      const setup = await newSetup({ approval: 'lead' })
      const [ann, bo, lead] = await Promise.all([user('Aan'), user('Abo'), user('Alead')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, bo)
      await addMember(setup.team.id, lead, 'lead')
      const annShift = await assigned(setup.shifts[0]!.id, ann)
      const swap = await ok(await json(ann.cookie, 'POST', shiftsApi.me.swap(annShift.assignment.id)))
      const offer = await ok(await json(bo.cookie, 'POST', shiftsApi.offers(swap.id), {}))
      const pending = await ok(await json(ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, offer.id)))
      expect(pending).toMatchObject({ status: 'pending_approval' })
      expect((await getEmailsTo(lead.email)).map(email => email.template?.name)).toContain('shifts-swap-pending')
      // Nothing moved yet.
      expect(await assignmentOf(ann, setup.shifts[0]!.id)).toBeDefined()

      // A volunteer cannot approve; the lead rejects: the swap is open again and the offer rejected.
      expect((await json(bo.cookie, 'POST', shiftsApi.approveSwap(swap.id))).status).toBe(403)
      const reopened = await ok(await json(lead.cookie, 'POST', shiftsApi.rejectSwap(swap.id)))
      expect(reopened).toMatchObject({ status: 'open' })
      expect(reopened.offers.find((item: Json) => item.id === offer.id)).toMatchObject({ status: 'rejected' })
      expect((await getEmailsTo(ann.email)).map(email => email.template?.name)).toContain('shifts-swap-rejected')

      // Offer again, accept, the lead approves: done.
      const second = await ok(await json(bo.cookie, 'POST', shiftsApi.offers(swap.id), {}))
      await ok(await json(ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, second.id)))
      const approved = await ok(await json(lead.cookie, 'POST', shiftsApi.approveSwap(swap.id)))
      expect(approved).toMatchObject({ status: 'completed' })
      expect(approved.offers.find((item: Json) => item.id === second.id)).toMatchObject({ status: 'accepted', approvedBy: lead.id })
      expect(await assignmentOf(bo, setup.shifts[0]!.id)).toBeDefined()
      // Approving twice is a conflict.
      await expectApiError(json(staff.cookie, 'POST', shiftsApi.approveSwap(swap.id)), 409, 'swap_changed')
    })

    it('allows a swap across teams only when both people are eligible for the other shift', async () => {
      const setup = await newSetup()
      const other = await createTeam(setup.op.id)
      const [otherShift] = await bulk(setup.schedule.id, { teamId: other.id, days: ['2027-06-29'], slots: [{ start: '10:00', end: '14:00' }] })
      const [ann, dan] = await Promise.all([user('Xann'), user('Xdan')])
      await addMember(setup.team.id, ann)
      await addMember(other.id, dan)
      const annShift = await assigned(setup.shifts[0]!.id, ann)
      const danShift = await assigned(otherShift!.id, dan)
      const swap = await ok(await json(ann.cookie, 'POST', shiftsApi.me.swap(annShift.assignment.id), { kind: 'trade' }))
      // Dan holds no role on Ann's team: the swap is not his to see or take.
      expect((await ok(await json(dan.cookie, 'GET', shiftsApi.swaps)) as unknown as Json[]).find(item => item.id === swap.id)).toBeUndefined()
      await expectApiError(json(dan.cookie, 'POST', shiftsApi.offers(swap.id), { assignmentId: danShift.assignment.id }), 409, 'guard_ineligible')
      // Dan joins Ann's team, but Ann is not on Dan's: giving Dan's shift back is still refused (the guards run for both).
      await addMember(setup.team.id, dan)
      await expectApiError(json(dan.cookie, 'POST', shiftsApi.offers(swap.id), { assignmentId: danShift.assignment.id }), 409, 'guard_ineligible')
      // Both on both teams: allowed.
      await addMember(other.id, ann)
      const offer = await ok(await json(dan.cookie, 'POST', shiftsApi.offers(swap.id), { assignmentId: danShift.assignment.id }))
      await ok(await json(ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, offer.id)))
      expect(await assignmentOf(ann, otherShift!.id)).toBeDefined()
      expect(await assignmentOf(dan, setup.shifts[0]!.id)).toBeDefined()
    })

    it('refuses a swap that breaks a guard, and completes once when two accepts race', async () => {
      const setup = await newSetup({ guards: { maxShiftsPerDay: 1 } })
      const [ann, bo, cy] = await Promise.all([user('Rann'), user('Rbo'), user('Rcy')])
      for (const who of [ann, bo, cy]) await addMember(setup.team.id, who)
      const annShift = await assigned(setup.shifts[0]!.id, ann)
      // Bo works the evening of the same day: taking Ann's morning would be two shifts that day.
      await assigned(setup.shifts[1]!.id, bo)
      const swap = await ok(await json(ann.cookie, 'POST', shiftsApi.me.swap(annShift.assignment.id)))
      await expectApiError(json(bo.cookie, 'POST', shiftsApi.offers(swap.id), {}), 409, 'guard_max_per_day')

      // Two offers, two accepts at once: one carries the swap out.
      const dee = await user('Rdee')
      await addMember(setup.team.id, dee)
      const cyOffer = await ok(await json(cy.cookie, 'POST', shiftsApi.offers(swap.id), {}))
      const deeOffer = await ok(await json(dee.cookie, 'POST', shiftsApi.offers(swap.id), {}))
      const answers = await Promise.all([
        json(ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, cyOffer.id)),
        json(ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, deeOffer.id)),
      ])
      expect(answers.map(response => response.status).sort()).toEqual([200, 409])
      const completed = (await getHooks()).filter(hook => hook.name === 'swap:completed' && hook.swapId === swap.id)
      expect(completed).toHaveLength(1)
      const winner = completed[0]!.userId
      expect([cy.id, dee.id]).toContain(winner)
      const mine = await myShifts(winner === cy.id ? cy : dee)
      expect(mine.map(item => item.shift.id)).toEqual([setup.shifts[0]!.id])
    })
  })

  describe('coverage, handover and approval', () => {
    const open = (who: Session, assignmentId: string, body: Json = {}) => json(who.cookie, 'POST', shiftsApi.me.swap(assignmentId), body)
    const offerOn = (who: Session, swapId: string, assignmentId?: string) => json(who.cookie, 'POST', shiftsApi.offers(swapId), assignmentId ? { assignmentId } : {})
    const countOf = async (who: Session) => (await myShifts(who)).length
    /** A setup with Ann on the morning shift and Bo on a shift two days later: a trade that breaks no guard. */
    async function tradeSetup(schedule: Json, lead = false) {
      const setup = await newSetup(schedule)
      const [ann, bo, boss] = await Promise.all([user('Tann'), user('Tbo'), user('Tlead')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, bo)
      if (lead) await addMember(setup.team.id, boss, 'lead')
      const [later] = await bulk(setup.schedule.id, { teamId: setup.team.id, days: ['2027-06-30'], slots: [{ start: '10:00', end: '14:00' }] })
      const annShift = await assigned(setup.shifts[0]!.id, ann)
      const boShift = await assigned(later!.id, bo)
      return { ...setup, later: later!, ann, bo, boss, annShift, boShift }
    }

    it('accepts every valid combination and refuses coverage "all" with release or both, on create and on a merged patch', async () => {
      const op = await createOperation()
      for (const [coverage, handover] of [['all', 'trade'], ['flexible', 'trade'], ['flexible', 'release'], ['flexible', 'both']]) {
        expect(await createSchedule(op.id, { coverage, handover, approval: 'lead' })).toMatchObject({ coverage, handover, approval: 'lead' })
      }
      for (const handover of ['release', 'both']) {
        await expectApiError(json(staff.cookie, 'POST', shiftsApi.admin.schedules, { operationId: op.id, name: 'x', coverage: 'all', handover }), 400, 'invalid_schedule_settings')
      }
      // The patch is checked merged with what is stored: `coverage: 'all'` alone on a `both` schedule is refused.
      const schedule = await createSchedule(op.id)
      await expectApiError(json(staff.cookie, 'PATCH', shiftsApi.admin.schedule(schedule.id), { coverage: 'all' }), 400, 'invalid_schedule_settings')
      const strict = await ok(await json(staff.cookie, 'PATCH', shiftsApi.admin.schedule(schedule.id), { coverage: 'all', handover: 'trade', approval: 'lead' }))
      expect(strict).toMatchObject({ coverage: 'all', handover: 'trade', approval: 'lead' })
      await expectApiError(json(staff.cookie, 'PATCH', shiftsApi.admin.schedule(schedule.id), { handover: 'both' }), 400, 'invalid_schedule_settings')
      // Copying from a schedule carries its settings over.
      const target = await createSchedule(op.id)
      const copied = await ok(await json(staff.cookie, 'POST', shiftsApi.admin.copyFrom(target.id), { scheduleId: schedule.id, offsetDays: 0 }))
      expect(copied.schedule).toMatchObject({ coverage: 'all', handover: 'trade', approval: 'lead' })
    })

    for (const approval of ['peer', 'lead'] as const) {
      it(`coverage "all" + trade (${approval}): trades keep both counts, nothing lowers one`, async () => {
        const s = await tradeSetup({ coverage: 'all', handover: 'trade', approval }, approval === 'lead')
        const [annBefore, boBefore] = [await countOf(s.ann), await countOf(s.bo)]
        // Opening a release is refused; opening without a kind is a trade.
        await expectApiError(open(s.ann, s.annShift.assignment.id, { kind: 'release' }), 409, 'handover_not_allowed')
        const swap = await ok(await open(s.ann, s.annShift.assignment.id))
        expect(swap).toMatchObject({ kind: 'trade', settings: { coverage: 'all', handover: 'trade', approval } })
        const detail = await ok(await json(s.ann.cookie, 'GET', shiftsApi.me.shift(s.annShift.assignment.id)))
        expect(detail.settings).toMatchObject({ coverage: 'all' })
        // An offer without a shift in return is refused.
        await expectApiError(offerOn(s.bo, swap.id), 409, 'handover_not_allowed')
        const offer = await ok(await offerOn(s.bo, swap.id, s.boShift.assignment.id))
        const accepted = await ok(await json(s.ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, offer.id)))
        if (approval === 'lead') {
          expect(accepted.status).toBe('pending_approval')
          const pending = (await getEmailsTo(s.boss.email)).find(email => email.template?.name === 'shifts-swap-pending')!
          expect(pending.text).toMatch(/want to trade shifts/)
          expect((await ok(await json(s.boss.cookie, 'POST', shiftsApi.approveSwap(swap.id)))).status).toBe('completed')
        }
        else {
          expect(accepted.status).toBe('completed')
        }
        expect(await assignmentOf(s.ann, s.later.id)).toBeDefined()
        expect(await assignmentOf(s.bo, s.shifts[0]!.id)).toBeDefined()
        expect([await countOf(s.ann), await countOf(s.bo)]).toEqual([annBefore, boBefore])
        expect((await getHooks()).filter(hook => hook.swapId === swap.id).every(hook => hook.kind === 'trade')).toBe(true)
        const completed = (await getEmailsTo(s.bo.email)).find(email => email.template?.name === 'shifts-swap-completed')!
        expect(completed.template!.props).toMatchObject({ trade: true })
      })
    }

    it('coverage "all" + trade: refuses accepting a release opened before the schedule changed, and the marketplace hides it', async () => {
      const s = await tradeSetup({})
      const cy = await user('Tcy')
      await addMember(s.team.id, cy)
      const swap = await ok(await open(s.ann, s.annShift.assignment.id, { kind: 'release' }))
      const offer = await ok(await offerOn(cy, swap.id))
      await ok(await json(staff.cookie, 'PATCH', shiftsApi.admin.schedule(s.schedule.id), { coverage: 'all', handover: 'trade' }))
      await expectApiError(json(s.ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, offer.id)), 409, 'handover_not_allowed')
      expect((await ok(await json(cy.cookie, 'GET', shiftsApi.swaps)) as unknown as Json[]).find(item => item.id === swap.id)).toBeUndefined()
      // A new offer on it is refused too, and Ann keeps her shift.
      const dee = await user('Tdee')
      await addMember(s.team.id, dee)
      await expectApiError(offerOn(dee, swap.id), 409, 'handover_not_allowed')
      expect(await countOf(s.ann)).toBe(1)
    })

    it('approving re-checks the settings: a release waiting for a lead is refused once coverage is "all"', async () => {
      const s = await tradeSetup({ approval: 'lead' }, true)
      const cy = await user('Tcy')
      await addMember(s.team.id, cy)
      const swap = await ok(await open(s.ann, s.annShift.assignment.id, { kind: 'release' }))
      const offer = await ok(await offerOn(cy, swap.id))
      expect((await ok(await json(s.ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, offer.id)))).status).toBe('pending_approval')
      await ok(await json(staff.cookie, 'PATCH', shiftsApi.admin.schedule(s.schedule.id), { coverage: 'all', handover: 'trade' }))
      await expectApiError(json(s.boss.cookie, 'POST', shiftsApi.approveSwap(swap.id)), 409, 'handover_not_allowed')
      expect(await assignmentOf(s.ann, s.shifts[0]!.id)).toBeDefined()
    })

    it('flexible + trade allows trades only; flexible + release gives away only; flexible + both lets the owner choose', async () => {
      const trade = await tradeSetup({ handover: 'trade' })
      await expectApiError(open(trade.ann, trade.annShift.assignment.id, { kind: 'release' }), 409, 'handover_not_allowed')
      expect(await ok(await open(trade.ann, trade.annShift.assignment.id))).toMatchObject({ kind: 'trade' })

      const release = await tradeSetup({ handover: 'release' })
      const cy = await user('Rcy')
      await addMember(release.team.id, cy)
      await expectApiError(open(release.ann, release.annShift.assignment.id, { kind: 'trade' }), 409, 'handover_not_allowed')
      const given = await ok(await open(release.ann, release.annShift.assignment.id))
      expect(given).toMatchObject({ kind: 'release' })
      await expectApiError(offerOn(release.bo, given.id, release.boShift.assignment.id), 400)
      const taken = await ok(await offerOn(cy, given.id))
      expect((await ok(await json(release.ann.cookie, 'POST', shiftsApi.acceptOffer(given.id, taken.id)))).status).toBe('completed')
      expect([await countOf(release.ann), await countOf(cy)]).toEqual([0, 1])
      expect((await getHooks()).filter(hook => hook.swapId === given.id).every(hook => hook.kind === 'release')).toBe(true)

      const both = await tradeSetup({ handover: 'both' })
      expect(await ok(await open(both.ann, both.annShift.assignment.id, { kind: 'trade' }))).toMatchObject({ kind: 'trade' })
      expect(await ok(await open(both.bo, both.boShift.assignment.id, { kind: 'release' }))).toMatchObject({ kind: 'release' })
    })

    it('aims a trade at one shift: only its holder sees it and offers that shift, and gets a proposal', async () => {
      const s = await tradeSetup({ coverage: 'all', handover: 'trade' })
      const cy = await user('Acy')
      await addMember(s.team.id, cy)
      const [cyDay] = await bulk(s.schedule.id, { teamId: s.team.id, days: ['2027-07-03'], slots: [{ start: '10:00', end: '14:00' }] })
      const cyShift = await assigned(cyDay!.id, cy)
      await expectApiError(open(s.ann, s.annShift.assignment.id, { kind: 'release', wantedAssignmentId: s.boShift.assignment.id }), 409, 'handover_not_allowed')
      await expectApiError(open(s.ann, s.annShift.assignment.id, { wantedAssignmentId: s.annShift.assignment.id }), 400)
      const swap = await ok(await open(s.ann, s.annShift.assignment.id, { wantedAssignmentId: s.boShift.assignment.id }))
      expect(swap).toMatchObject({ kind: 'trade', wantedAssignmentId: s.boShift.assignment.id, wantedShift: { id: s.later.id } })
      expect((await getEmailsTo(s.bo.email)).find(email => email.template?.name === 'shifts-swap-proposed')).toBeDefined()
      expect((await ok(await json(cy.cookie, 'GET', shiftsApi.swaps)) as unknown as Json[]).find(item => item.id === swap.id)).toBeUndefined()
      expect((await ok(await json(s.bo.cookie, 'GET', shiftsApi.swaps)) as unknown as Json[]).find(item => item.id === swap.id)).toBeDefined()
      await expectApiError(offerOn(cy, swap.id, cyShift.assignment.id), 409, 'not_wanted')
      const offer = await ok(await offerOn(s.bo, swap.id, s.boShift.assignment.id))
      expect((await ok(await json(s.ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, offer.id)))).status).toBe('completed')
    })

    /** A second published schedule in the same operation, with one shift for the team on another day. */
    async function otherSchedule(setup: { op: Json, team: Json }, body: Json, day = '2027-07-04') {
      const schedule = await createSchedule(setup.op.id, body)
      const [shift] = await bulk(schedule.id, { teamId: setup.team.id, days: [day], slots: [{ start: '10:00', end: '14:00' }] })
      await publish(schedule.id)
      return { schedule, shift: shift! }
    }

    it('keeps a shift that must be worked inside its schedule: no trade into or out of another schedule', async () => {
      // The strict schedule: every shift must be worked, trades only. Another schedule of the same operation is flexible.
      const s = await tradeSetup({ coverage: 'all', handover: 'trade' })
      const flexible = await otherSchedule(s, { coverage: 'flexible', handover: 'both' })
      const dee = await user('Xdee')
      await addMember(s.team.id, dee)
      const deeShift = await assigned(flexible.shift.id, dee)
      // Ann offers her strict shift for Dee's flexible one: refused from either side, and when aimed at it.
      const annSwap = await ok(await open(s.ann, s.annShift.assignment.id))
      await expectApiError(offerOn(dee, annSwap.id, deeShift.assignment.id), 409, 'handover_cross_schedule')
      const deeSwap = await ok(await open(dee, deeShift.assignment.id, { kind: 'trade' }))
      await expectApiError(offerOn(s.ann, deeSwap.id, s.annShift.assignment.id), 409, 'handover_cross_schedule')
      await ok(await json(s.bo.cookie, 'POST', shiftsApi.offers(annSwap.id), { assignmentId: s.boShift.assignment.id }))
      const [ann2] = await bulk(s.schedule.id, { teamId: s.team.id, days: ['2027-07-05'], slots: [{ start: '10:00', end: '14:00' }] })
      const annSecond = await assigned(ann2!.id, s.ann)
      await expectApiError(open(s.ann, annSecond.assignment.id, { wantedAssignmentId: deeShift.assignment.id }), 409, 'handover_cross_schedule')

      // Two flexible schedules trade freely, unless one of them allows no trades.
      const a = await tradeSetup({})
      const b = await otherSchedule(a, { handover: 'both' })
      const releaseOnly = await otherSchedule(a, { handover: 'release' }, '2027-07-06')
      const [eve, fay] = await Promise.all([user('Xeve'), user('Xfay')])
      for (const who of [eve, fay]) await addMember(a.team.id, who)
      const eveShift = await assigned(b.shift.id, eve)
      const fayShift = await assigned(releaseOnly.shift.id, fay)
      const trade = await ok(await open(a.ann, a.annShift.assignment.id, { kind: 'trade' }))
      await expectApiError(offerOn(fay, trade.id, fayShift.assignment.id), 409, 'handover_not_allowed')
      const offer = await ok(await offerOn(eve, trade.id, eveShift.assignment.id))
      // The other schedule switches to "every shift" before the owner accepts: refused at accept time.
      await ok(await json(staff.cookie, 'PATCH', shiftsApi.admin.schedule(b.schedule.id), { coverage: 'all', handover: 'trade' }))
      await expectApiError(json(a.ann.cookie, 'POST', shiftsApi.acceptOffer(trade.id, offer.id)), 409, 'handover_cross_schedule')
      expect(await countOf(a.ann)).toBe(1)
    })

    it('needs a lead when the schedule of the shift given back asks for one', async () => {
      const s = await tradeSetup({ approval: 'peer' }, true)
      const leadSchedule = await otherSchedule(s, { handover: 'trade', approval: 'lead' })
      const dee = await user('Ldee')
      await addMember(s.team.id, dee)
      const deeShift = await assigned(leadSchedule.shift.id, dee)
      const swap = await ok(await open(s.ann, s.annShift.assignment.id, { kind: 'trade' }))
      const offer = await ok(await offerOn(dee, swap.id, deeShift.assignment.id))
      expect((await ok(await json(s.ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, offer.id)))).status).toBe('pending_approval')
      expect(await assignmentOf(s.ann, s.shifts[0]!.id)).toBeDefined()
      expect((await json(dee.cookie, 'POST', shiftsApi.approveSwap(swap.id))).status).toBe(403)
      expect((await ok(await json(s.boss.cookie, 'POST', shiftsApi.approveSwap(swap.id)))).status).toBe('completed')
      expect(await assignmentOf(s.ann, leadSchedule.shift.id)).toBeDefined()
    })

    it('never lets a party of the swap approve it, even as a lead; staff may', async () => {
      const s = await tradeSetup({ approval: 'lead' }, true)
      const [cid, dot] = await Promise.all([user('Pcid'), user('Pdot')])
      await addMember(s.team.id, cid, 'lead')
      await addMember(s.team.id, dot, 'lead')
      // The owner leads the team: opening, accepting and approving their own swap is refused.
      const cidShift = await assigned(s.shifts[1]!.id, cid)
      const own = await ok(await open(cid, cidShift.assignment.id))
      const ownOffer = await ok(await offerOn(s.bo, own.id))
      expect((await ok(await json(cid.cookie, 'POST', shiftsApi.acceptOffer(own.id, ownOffer.id)))).status).toBe('pending_approval')
      // The approval email goes to the other leads, not to the owner.
      expect((await getEmailsTo(cid.email)).map(email => email.template?.name)).not.toContain('shifts-swap-pending')
      await expectApiError(json(cid.cookie, 'POST', shiftsApi.approveSwap(own.id)), 403, 'swap_party')
      await expectApiError(json(cid.cookie, 'POST', shiftsApi.rejectSwap(own.id)), 403, 'swap_party')
      expect((await ok(await json(staff.cookie, 'POST', shiftsApi.approveSwap(own.id)))).status).toBe('completed')

      // The offerer leads the team: approving the swap they offered on is refused; another lead approves.
      const swap = await ok(await open(s.ann, s.annShift.assignment.id))
      const offer = await ok(await offerOn(dot, swap.id))
      await ok(await json(s.ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, offer.id)))
      await expectApiError(json(dot.cookie, 'POST', shiftsApi.approveSwap(swap.id)), 403, 'swap_party')
      expect(await assignmentOf(s.ann, s.shifts[0]!.id)).toBeDefined()
      expect((await ok(await json(s.boss.cookie, 'POST', shiftsApi.approveSwap(swap.id)))).status).toBe('completed')
      expect(await assignmentOf(dot, s.shifts[0]!.id)).toBeDefined()
    })

    it('lets only leads of the team whose schedule asks for approval approve, not a lead of the team given back', async () => {
      // Team A works a schedule with lead approval; team B a peer schedule of the same operation.
      const a = await newSetup({ approval: 'lead' })
      const teamB = await createTeam(a.op.id)
      const scheduleB = await createSchedule(a.op.id, { approval: 'peer' })
      const [shiftB] = await bulk(scheduleB.id, { teamId: teamB.id, days: ['2027-07-02'], slots: [{ start: '10:00', end: '14:00' }] })
      await publish(scheduleB.id)
      const [ann, bea, ben, ali] = await Promise.all([user('Bann'), user('Bbea'), user('Bben'), user('Bali')])
      // Both people work both teams; Bea and Ben lead team B, Ali leads team A.
      await addMember(a.team.id, ann)
      await addMember(teamB.id, ann)
      await addMember(a.team.id, bea)
      await addMember(teamB.id, bea, 'lead')
      await addMember(teamB.id, ben, 'lead')
      await addMember(a.team.id, ali, 'lead')
      const annShift = await assigned(a.shifts[0]!.id, ann)
      const beaShift = await assigned(shiftB!.id, bea)
      const swap = await ok(await open(ann, annShift.assignment.id, { kind: 'trade' }))
      const offer = await ok(await offerOn(bea, swap.id, beaShift.assignment.id))
      expect((await ok(await json(ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, offer.id)))).status).toBe('pending_approval')
      // Only team A's leads are asked.
      expect((await getEmailsTo(ali.email)).map(email => email.template?.name)).toContain('shifts-swap-pending')
      expect((await getEmailsTo(ben.email)).map(email => email.template?.name)).not.toContain('shifts-swap-pending')
      // The offerer, a lead of team B, cannot approve as "lead of the team given back"; nor can another lead of team B.
      await expectApiError(json(bea.cookie, 'POST', shiftsApi.approveSwap(swap.id)), 403, 'swap_party')
      expect((await json(ben.cookie, 'POST', shiftsApi.approveSwap(swap.id))).status).toBe(403)
      expect(await assignmentOf(ann, a.shifts[0]!.id)).toBeDefined()
      // Team A's lead approves.
      expect((await ok(await json(ali.cookie, 'POST', shiftsApi.approveSwap(swap.id)))).status).toBe('completed')
      expect(await assignmentOf(bea, a.shifts[0]!.id)).toBeDefined()
      expect(await assignmentOf(ann, shiftB!.id)).toBeDefined()
    })

    it('replaces a stale open swap on reopening, and refuses while offers wait on it', async () => {
      const s = await tradeSetup({})
      const swapStatus = async (id: string) => (await ok(await json(staff.cookie, 'GET', `${shiftsApi.admin.swaps}?operationId=${s.op.id}`)) as unknown as Json[]).find(item => item.id === id)!.status
      // Another kind asked for: the open swap is cancelled and a new one opened.
      const trade = await ok(await open(s.ann, s.annShift.assignment.id, { kind: 'trade' }))
      const release = await ok(await open(s.ann, s.annShift.assignment.id, { kind: 'release' }))
      expect(release.id).not.toBe(trade.id)
      expect(release.kind).toBe('release')
      expect(await swapStatus(trade.id)).toBe('cancelled')
      // The schedule no longer allows it: reopening without a kind replaces it with a trade.
      await ok(await json(staff.cookie, 'PATCH', shiftsApi.admin.schedule(s.schedule.id), { coverage: 'all', handover: 'trade' }))
      const detail = await ok(await json(s.ann.cookie, 'GET', shiftsApi.me.shift(s.annShift.assignment.id)))
      expect(detail.swapDetail).toMatchObject({ id: release.id, kind: 'release' })
      const replaced = await ok(await open(s.ann, s.annShift.assignment.id))
      expect(replaced).toMatchObject({ kind: 'trade' })
      expect(await swapStatus(release.id)).toBe('cancelled')
      // With an offer waiting, a stale swap is not replaced.
      await ok(await json(staff.cookie, 'PATCH', shiftsApi.admin.schedule(s.schedule.id), { coverage: 'flexible', handover: 'both' }))
      const cy = await user('Scy')
      await addMember(s.team.id, cy)
      await ok(await open(s.bo, s.boShift.assignment.id, { kind: 'release' }))
      const boSwap = (await assignmentOf(s.bo, s.later.id))!.swap
      await ok(await offerOn(cy, boSwap.id))
      await expectApiError(open(s.bo, s.boShift.assignment.id, { kind: 'trade' }), 409, 'swap_changed')
      expect(await swapStatus(boSwap.id)).toBe('offered')
    })

    it('runs the guards for both people at offer and accept time, each answering a code naming the guard', async () => {
      // Overlap: Bo works 12:00–15:00, so taking Ann's 10:00–14:00 overlaps.
      const overlap = await tradeSetup({ coverage: 'all', handover: 'trade' })
      const [busy] = await bulk(overlap.schedule.id, { teamId: overlap.team.id, days: ['2027-06-28'], slots: [{ start: '12:00', end: '15:00' }] })
      await assigned(busy!.id, overlap.bo)
      const swap1 = await ok(await open(overlap.ann, overlap.annShift.assignment.id))
      await expectApiError(offerOn(overlap.bo, swap1.id, overlap.boShift.assignment.id), 409, 'guard_overlap')

      // Rest: Bo works the evening of the same day, 4 hours after Ann's shift ends; 6 are required.
      const rest = await tradeSetup({ coverage: 'all', handover: 'trade', guards: { minRestHours: 6 } })
      await assigned(rest.shifts[1]!.id, rest.bo)
      const swap2 = await ok(await open(rest.ann, rest.annShift.assignment.id))
      await expectApiError(offerOn(rest.bo, swap2.id, rest.boShift.assignment.id), 409, 'guard_rest')

      // Max per day: one shift a day, and Bo works that evening.
      const perDay = await tradeSetup({ coverage: 'all', handover: 'trade', guards: { maxShiftsPerDay: 1 } })
      await assigned(perDay.shifts[1]!.id, perDay.bo)
      const swap3 = await ok(await open(perDay.ann, perDay.annShift.assignment.id))
      await expectApiError(offerOn(perDay.bo, swap3.id, perDay.boShift.assignment.id), 409, 'guard_max_per_day')

      // Ineligible: the shift needs a lead, and Bo is a volunteer.
      const role = await tradeSetup({ coverage: 'all', handover: 'trade' })
      const leadRole = await ok(await json(staff.cookie, 'POST', shiftsApi.admin.roles(role.schedule.id), { teamId: role.team.id, teamRole: 'lead', name: 'Lead' }))
      const lead = await user('Gba')
      await addMember(role.team.id, lead, 'lead')
      const leadShift = await assigned(role.shifts[1]!.id, lead, { shiftRoleId: leadRole.id })
      const swap4 = await ok(await open(lead, leadShift.assignment.id))
      await expectApiError(offerOn(role.bo, swap4.id, role.boShift.assignment.id), 409, 'guard_ineligible')

      // Capacity: one person per shift, and staff forced a second onto Ann's.
      const full = await tradeSetup({ coverage: 'all', handover: 'trade', maxPerShift: 1 })
      const extra = await user('Gextra')
      await addMember(full.team.id, extra)
      await assigned(full.shifts[0]!.id, extra, { force: true })
      const swap5 = await ok(await open(full.ann, full.annShift.assignment.id))
      await expectApiError(offerOn(full.bo, swap5.id, full.boShift.assignment.id), 409, 'guard_capacity')

      // The owner's side: Ann works at the time of Bo's shift too, so taking it overlaps (her userId in the answer).
      const owner = await tradeSetup({ coverage: 'all', handover: 'trade' })
      const [clash] = await bulk(owner.schedule.id, { teamId: owner.team.id, days: ['2027-06-30'], slots: [{ start: '11:00', end: '13:00' }] })
      await assigned(clash!.id, owner.ann)
      const swap6 = await ok(await open(owner.ann, owner.annShift.assignment.id))
      const refused = await json(owner.bo.cookie, 'POST', shiftsApi.offers(swap6.id), { assignmentId: owner.boShift.assignment.id })
      expect(refused.status).toBe(409)
      expect(await refused.json()).toMatchObject({ data: { code: 'guard_overlap', userId: owner.ann.id } })

      // At accept time: Bo took on a clashing shift after offering.
      const late = await tradeSetup({ coverage: 'all', handover: 'trade' })
      const swap7 = await ok(await open(late.ann, late.annShift.assignment.id))
      const offer = await ok(await offerOn(late.bo, swap7.id, late.boShift.assignment.id))
      const [later] = await bulk(late.schedule.id, { teamId: late.team.id, days: ['2027-06-28'], slots: [{ start: '09:00', end: '11:00' }] })
      await assigned(later!.id, late.bo)
      await expectApiError(json(late.ann.cookie, 'POST', shiftsApi.acceptOffer(swap7.id, offer.id)), 409, 'guard_overlap')
    })
  })

  describe('attendance', () => {
    it('shows the pass and checks in only inside the window, once', async () => {
      const setup = await newSetup()
      const other = await createTeam(setup.op.id)
      const [ann, lead, otherLead] = await Promise.all([user('Pann'), user('Plead'), user('Pother')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, lead, 'lead')
      await addMember(other.id, otherLead, 'lead')
      const shiftId = setup.shifts[0]!.id
      const { assignment } = await assigned(shiftId, ann)

      // Three hours ahead: no pass, no check-in yet.
      await patchShift(shiftId, { startsAt: iso(3 * HOUR), endsAt: iso(6 * HOUR) })
      const early = await ok(await json(ann.cookie, 'GET', shiftsApi.me.pass(assignment.id)))
      expect(early).toMatchObject({ available: false, code: null, svg: null })
      // Only the person sees their pass.
      expect((await json(lead.cookie, 'GET', shiftsApi.me.pass(assignment.id))).status).toBe(404)

      // Half an hour ahead: the pass shows.
      await patchShift(shiftId, { startsAt: iso(HOUR / 2), endsAt: iso(4 * HOUR) })
      const pass = await ok(await json(ann.cookie, 'GET', shiftsApi.me.pass(assignment.id)))
      expect(pass.available).toBe(true)
      expect(pass.code).toMatch(/^[0-9a-f]{64}$/)
      expect(pass.svg).toContain('<svg')

      // A lead of another team: 403 on this team's scanner, 404 for this code on their own.
      expect((await json(otherLead.cookie, 'POST', shiftsApi.teams.checkIn(setup.team.id), { code: pass.code })).status).toBe(403)
      await expectApiError(json(otherLead.cookie, 'POST', shiftsApi.teams.checkIn(other.id), { code: pass.code }), 404)
      await expectApiError(json(lead.cookie, 'POST', shiftsApi.teams.checkIn(setup.team.id), { code: 'f'.repeat(64) }), 404)
      // A volunteer cannot check in.
      expect((await json(ann.cookie, 'POST', shiftsApi.teams.checkIn(setup.team.id), { code: pass.code })).status).toBe(403)

      const first = await ok(await json(lead.cookie, 'POST', shiftsApi.teams.checkIn(setup.team.id), { code: pass.code }))
      expect(first).toMatchObject({ ok: true, alreadyCheckedIn: false, assignment: { id: assignment.id, status: 'attended', checkedInBy: lead.id } })
      const second = await ok(await json(lead.cookie, 'POST', shiftsApi.teams.checkIn(setup.team.id), { code: pass.code }))
      expect(second).toMatchObject({ alreadyCheckedIn: true, checkedInAt: first.checkedInAt })
      expect((await getHooks()).filter(hook => hook.name === 'attendance:marked' && hook.assignmentId === assignment.id)).toHaveLength(1)

      // After the shift: closed.
      const late = await assigned(setup.shifts[1]!.id, ann)
      await patchShift(setup.shifts[1]!.id, { startsAt: iso(-4 * HOUR), endsAt: iso(-2 * HOUR) })
      const latePass = await ok(await json(ann.cookie, 'GET', shiftsApi.me.pass(late.assignment.id)))
      expect(latePass.available).toBe(false)
      // The code is never shown outside the window, so staff read it from nowhere: a lead marks the no-show instead.
      const marked = await ok(await json(lead.cookie, 'POST', shiftsApi.noShow(late.assignment.id)))
      expect(marked).toMatchObject({ status: 'no_show' })
      expect((await ok(await json(lead.cookie, 'POST', shiftsApi.attended(late.assignment.id))))).toMatchObject({ status: 'attended' })
      expect((await json(ann.cookie, 'POST', shiftsApi.noShow(late.assignment.id))).status).toBe(403)
    })

    it('checks in on any shift without picking a team: shifts:checkin anywhere, leads on their own teams', async () => {
      const setup = await newSetup()
      const other = await createTeam(setup.op.id)
      const [ann, bob, lead, otherLead, plain] = await Promise.all([user('Aann'), user('Abob'), user('Alead'), user('Aother'), user('Aplain')])
      const gate = await user('Agate', 'check.test')
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, bob)
      await addMember(setup.team.id, lead, 'lead')
      await addMember(other.id, otherLead, 'lead')
      const shiftId = setup.shifts[0]!.id
      const [first, second] = [await assigned(shiftId, ann), await assigned(shiftId, bob)]
      await patchShift(shiftId, { startsAt: iso(HOUR / 2), endsAt: iso(4 * HOUR) })
      const annCode = (await ok(await json(ann.cookie, 'GET', shiftsApi.me.pass(first.assignment.id)))).code as string
      const bobCode = (await ok(await json(bob.cookie, 'GET', shiftsApi.me.pass(second.assignment.id)))).code as string

      // Unknown codes and codes of a team the caller does not lead are the same 404, for a lead and a plain user alike.
      await expectApiError(json(gate.cookie, 'POST', shiftsApi.checkIn, { code: 'f'.repeat(64) }), 404)
      await expectApiError(json(otherLead.cookie, 'POST', shiftsApi.checkIn, { code: annCode }), 404)
      await expectApiError(json(plain.cookie, 'POST', shiftsApi.checkIn, { code: annCode }), 404)
      await expectApiError(json(ann.cookie, 'POST', shiftsApi.checkIn, { code: bobCode }), 404)
      // Signed out: 401.
      expect((await json(undefined, 'POST', shiftsApi.checkIn, { code: annCode })).status).toBe(401)

      // A holder of `shifts:checkin` checks in on a team they do not lead, through a token that carries only that scope.
      const gateToken = await createToken(gate.cookie, ['shifts:checkin'])
      const scanned = await ok(await apiClient({ bearer: gateToken }).fetch('POST', shiftsApi.checkIn, { code: annCode }))
      expect(scanned).toMatchObject({ ok: true, alreadyCheckedIn: false, assignment: { id: first.assignment.id, status: 'attended', checkedInBy: gate.id }, shift: { id: shiftId } })
      // No `shifts:pii`: no contact details.
      expect(scanned.assignment.person.email).toBeUndefined()
      expect((await ok(await json(gate.cookie, 'POST', shiftsApi.checkIn, { code: annCode }))).alreadyCheckedIn).toBe(true)
      // A plain user's token without `shifts:checkin` or `shifts:lead`: 403 before the code is looked at.
      const plainToken = await createToken(plain.cookie, ['shifts'])
      await expectApiError(apiClient({ bearer: plainToken }).fetch('POST', shiftsApi.checkIn, { code: bobCode }), 403, 'insufficient_scope')

      // A lead of the team checks in through the same route.
      const byLead = await ok(await json(lead.cookie, 'POST', shiftsApi.checkIn, { code: bobCode }))
      expect(byLead).toMatchObject({ ok: true, alreadyCheckedIn: false, assignment: { id: second.assignment.id, checkedInBy: lead.id } })
      expect((await getHooks()).filter(hook => hook.name === 'attendance:marked' && [first.assignment.id, second.assignment.id].includes(hook.assignmentId!))).toHaveLength(2)

      // The window still applies.
      const late = await assigned(setup.shifts[1]!.id, ann)
      await patchShift(setup.shifts[1]!.id, { startsAt: iso(HOUR / 2), endsAt: iso(HOUR) })
      const { code: lateCode } = await ok(await json(ann.cookie, 'GET', shiftsApi.me.pass(late.assignment.id)))
      await patchShift(setup.shifts[1]!.id, { startsAt: iso(3 * HOUR), endsAt: iso(4 * HOUR) })
      await expectApiError(json(gate.cookie, 'POST', shiftsApi.checkIn, { code: lateCode }), 409, 'outside_window')
    })

    it('refuses a check-in outside the window', async () => {
      const setup = await newSetup()
      const [ann, lead] = await Promise.all([user('Wann'), user('Wlead')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, lead, 'lead')
      const { assignment } = await assigned(setup.shifts[0]!.id, ann)
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(HOUR / 2), endsAt: iso(HOUR) })
      const { code } = await ok(await json(ann.cookie, 'GET', shiftsApi.me.pass(assignment.id)))
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(3 * HOUR), endsAt: iso(4 * HOUR) })
      await expectApiError(json(lead.cookie, 'POST', shiftsApi.teams.checkIn(setup.team.id), { code }), 409, 'outside_window')
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(-3 * HOUR), endsAt: iso(-HOUR) })
      await expectApiError(json(lead.cookie, 'POST', shiftsApi.teams.checkIn(setup.team.id), { code }), 409, 'outside_window')
    })
  })

  describe('who is on shift now, and contact details', () => {
    it('shows the people on shift and the lead on duty; contact details only with shifts:pii', async () => {
      const setup = await newSetup()
      const [ann, lead, outsider] = await Promise.all([user('Nann'), user('Nlead'), user('Nout')])
      const manager = await user('Nmgr', 'mgr.test')
      const wild = await user('Nwild', 'wild.test')
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, lead, 'lead')
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(-HOUR), endsAt: iso(HOUR) })
      await assigned(setup.shifts[0]!.id, ann)
      await assigned(setup.shifts[0]!.id, lead)

      const forStaff = await ok(await json(staff.cookie, 'GET', shiftsApi.now(setup.op.id)))
      expect(forStaff.teams).toHaveLength(1)
      expect(forStaff.teams[0].leads.map((person: Json) => person.userId)).toEqual([lead.id])
      expect(forStaff.teams[0].shifts[0].assignees.find((item: Json) => item.userId === ann.id).person).toMatchObject({ name: ann.name, email: ann.email })

      // Ann takes part (an explicit team role): names, no contact details.
      const forAnn = await ok(await json(ann.cookie, 'GET', shiftsApi.now(setup.op.id)))
      const annPerson = forAnn.teams[0].shifts[0].assignees.find((item: Json) => item.userId === ann.id).person
      expect(annPerson.name).toBe(ann.name)
      expect(annPerson.email).toBeUndefined()
      expect(forAnn.teams[0].leads[0].email).toBeUndefined()
      // Somebody outside the operation does not see it.
      expect((await json(outsider.cookie, 'GET', shiftsApi.now(setup.op.id))).status).toBe(403)
      // `shifts:manage` without `shifts:pii`, and `shifts:*`: no contact details.
      for (const who of [manager, wild]) {
        const view = await ok(await json(who.cookie, 'GET', shiftsApi.now(setup.op.id)))
        expect(view.teams[0].shifts[0].assignees[0].person.email).toBeUndefined()
      }

      // The team view: the lead reads names; staff with pii the contact details; a volunteer nothing.
      const leadView = await ok(await json(lead.cookie, 'GET', shiftsApi.teams.shifts(setup.team.id))) as unknown as Json[]
      expect(leadView.find(shift => shift.id === setup.shifts[0]!.id)!.assignees.map((item: Json) => item.person.email)).toEqual([undefined, undefined])
      const staffView = await ok(await json(staff.cookie, 'GET', shiftsApi.teams.shifts(setup.team.id))) as unknown as Json[]
      expect(staffView.find(shift => shift.id === setup.shifts[0]!.id)!.assignees.map((item: Json) => item.person.email).sort()).toEqual([ann.email, lead.email].sort())
      expect((await json(ann.cookie, 'GET', shiftsApi.teams.shifts(setup.team.id))).status).toBe(403)

      // The detail page names the lead on duty.
      const mine = (await assignmentOf(ann, setup.shifts[0]!.id))!
      const detail = await ok(await json(ann.cookie, 'GET', shiftsApi.me.shift(mine.assignment.id)))
      expect(detail.leadsOnDuty.map((person: Json) => person.userId)).toEqual([lead.id])
    })

    it('reads my shifts with a token holding the shifts scope, and nothing staff-only', async () => {
      const setup = await newSetup()
      const ann = await user('Tann')
      await addMember(setup.team.id, ann)
      await assigned(setup.shifts[0]!.id, ann)
      const token = await createToken(ann.cookie, ['shifts'])
      const bearer = apiClient({ bearer: token })
      expect(await (await bearer.fetch('GET', shiftsApi.me.shifts)).json()).toHaveLength(1)
      await expectApiError(bearer.fetch('GET', shiftsApi.admin.schedules), 403)
      // `shifts:swap` is not in the scope.
      const mine = (await assignmentOf(ann, setup.shifts[0]!.id))!
      await expectApiError(bearer.fetch('POST', shiftsApi.me.swap(mine.assignment.id)), 403, 'insufficient_scope')
    })
  })

  describe('people leaving a team', () => {
    it('cancels their future shifts on the team, and the ones a lower role no longer meets', async () => {
      const setup = await newSetup()
      const role = await ok(await json(staff.cookie, 'POST', shiftsApi.admin.roles(setup.schedule.id), { teamId: setup.team.id, teamRole: 'lead', name: 'Lead' }))
      const [ann, bo] = await Promise.all([user('Lann'), user('Lbo')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, bo, 'lead')
      const annShift = await assigned(setup.shifts[0]!.id, ann)
      const swap = await ok(await json(ann.cookie, 'POST', shiftsApi.me.swap(annShift.assignment.id)))
      const boPlain = await assigned(setup.shifts[0]!.id, bo)
      const boLead = await assigned(setup.shifts[1]!.id, bo, { shiftRoleId: role.id })

      await ok(await json(staff.cookie, 'DELETE', teamsApi.admin.member(setup.team.id, ann.id)))
      expect(await myShifts(ann)).toEqual([])
      expect((await getHooks()).find(hook => hook.name === 'assignment:changed' && hook.assignmentId === annShift.assignment.id && hook.status === 'cancelled')).toMatchObject({ previousStatus: 'assigned' })
      // The swap of the cancelled assignment is gone from the marketplace.
      expect((await ok(await json(bo.cookie, 'GET', shiftsApi.swaps)) as unknown as Json[]).find(item => item.id === swap.id)).toBeUndefined()

      // Bo goes from lead to volunteer: the lead shift is cancelled, the plain one kept.
      await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.member(setup.team.id, bo.id), { role: 'volunteer' }))
      const left = await myShifts(bo)
      expect(left.map(item => item.assignment.id)).toEqual([boPlain.assignment.id])
      expect((await getHooks()).find(hook => hook.assignmentId === boLead.assignment.id && hook.status === 'cancelled')).toBeDefined()
    })

    it('cancels an assignment for staff, never an attended one', async () => {
      const setup = await newSetup()
      const ann = await user('Kann')
      await addMember(setup.team.id, ann)
      const { assignment } = await assigned(setup.shifts[0]!.id, ann)
      await ok(await json(staff.cookie, 'DELETE', shiftsApi.admin.assignment(assignment.id)))
      expect(await myShifts(ann)).toEqual([])
      const again = await assigned(setup.shifts[0]!.id, ann)
      // Attendance is marked once check-in opens.
      await expectApiError(json(staff.cookie, 'POST', shiftsApi.attended(again.assignment.id)), 409, 'outside_window')
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(HOUR / 2), endsAt: iso(3 * HOUR) })
      await ok(await json(staff.cookie, 'POST', shiftsApi.attended(again.assignment.id)))
      await expectApiError(json(staff.cookie, 'DELETE', shiftsApi.admin.assignment(again.assignment.id)), 409, 'invalid_transition')
      // A schedule with people on it cannot be deleted; a shift neither.
      await expectApiError(json(staff.cookie, 'DELETE', shiftsApi.admin.schedule(setup.schedule.id)), 409, 'schedule_in_use')
      await expectApiError(json(staff.cookie, 'DELETE', shiftsApi.admin.shift(setup.shifts[0]!.id)), 409, 'shift_in_use')
      await ok(await json(staff.cookie, 'DELETE', shiftsApi.admin.shift(setup.shifts[1]!.id)))
    })
  })

  describe('races and recovery', () => {
    const swapOf = async (operationId: string, swapId: string): Promise<Json> =>
      (await ok(await json(staff.cookie, 'GET', `${shiftsApi.admin.swaps}?operationId=${operationId}`)) as unknown as Json[]).find(item => item.id === swapId)!

    it('settles a withdraw and an approval at once one way, never half', async () => {
      for (let round = 0; round < 3; round++) {
        const setup = await newSetup({ approval: 'lead' })
        const [ann, bo, lead] = await Promise.all([user('Qann'), user('Qbo'), user('Qlead')])
        await addMember(setup.team.id, ann)
        await addMember(setup.team.id, bo)
        await addMember(setup.team.id, lead, 'lead')
        const annShift = await assigned(setup.shifts[0]!.id, ann)
        const swap = await ok(await json(ann.cookie, 'POST', shiftsApi.me.swap(annShift.assignment.id)))
        const offer = await ok(await json(bo.cookie, 'POST', shiftsApi.offers(swap.id), {}))
        await ok(await json(ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, offer.id)))
        const answers = await Promise.all([
          json(bo.cookie, 'DELETE', shiftsApi.offer(swap.id, offer.id)),
          json(lead.cookie, 'POST', shiftsApi.approveSwap(swap.id)),
        ])
        expect(answers.filter(response => response.status < 300)).toHaveLength(1)
        const after = await swapOf(setup.op.id, swap.id)
        const finalOffer = after.offers.find((item: Json) => item.id === offer.id)
        if (after.status === 'completed') {
          expect(finalOffer.status).toBe('accepted')
          expect(await assignmentOf(bo, setup.shifts[0]!.id)).toBeDefined()
        }
        else {
          expect(after.status).toBe('open')
          expect(['withdrawn', 'rejected']).toContain(finalOffer.status)
          expect(await assignmentOf(ann, setup.shifts[0]!.id)).toBeDefined()
        }
      }
    })

    it('keeps the earliest of two offers of one person', async () => {
      const setup = await newSetup()
      const [ann, bo] = await Promise.all([user('Dann'), user('Dbo')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, bo)
      const annShift = await assigned(setup.shifts[0]!.id, ann)
      const swap = await ok(await json(ann.cookie, 'POST', shiftsApi.me.swap(annShift.assignment.id)))
      const answers = await Promise.all([json(bo.cookie, 'POST', shiftsApi.offers(swap.id), {}), json(bo.cookie, 'POST', shiftsApi.offers(swap.id), {})])
      expect(answers.map(response => response.status).sort()).toEqual([201, 409])
      expect((await swapOf(setup.op.id, swap.id)).offers.filter((item: Json) => item.status === 'offered')).toHaveLength(1)
    })

    it('refuses to give back a shift whose own swap waits for approval', async () => {
      const setup = await newSetup({ approval: 'lead' })
      const [ann, bo, cy] = await Promise.all([user('Gann'), user('Gbo'), user('Gcy')])
      for (const who of [ann, bo, cy]) await addMember(setup.team.id, who)
      const [extra] = await bulk(setup.schedule.id, { teamId: setup.team.id, days: ['2027-07-02'], slots: [{ start: '10:00', end: '14:00' }] })
      const annShift = await assigned(setup.shifts[0]!.id, ann)
      const boShift = await assigned(extra!.id, bo)
      // Bo's own shift is accepted in a swap with Cy, waiting for approval.
      const boSwap = await ok(await json(bo.cookie, 'POST', shiftsApi.me.swap(boShift.assignment.id)))
      const cyOffer = await ok(await json(cy.cookie, 'POST', shiftsApi.offers(boSwap.id), {}))
      await ok(await json(bo.cookie, 'POST', shiftsApi.acceptOffer(boSwap.id, cyOffer.id)))
      const annSwap = await ok(await json(ann.cookie, 'POST', shiftsApi.me.swap(annShift.assignment.id), { kind: 'trade' }))
      await expectApiError(json(bo.cookie, 'POST', shiftsApi.offers(annSwap.id), { assignmentId: boShift.assignment.id }), 409, 'not_swappable')
    })

    it('recovers a swap stuck halfway: staff cancel puts the shift back, the owner may withdraw a stale one', async () => {
      const setup = await newSetup()
      const [ann, bo] = await Promise.all([user('Sann'), user('Sbo')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, bo)
      const [extra] = await bulk(setup.schedule.id, { teamId: setup.team.id, days: ['2027-07-02'], slots: [{ start: '10:00', end: '14:00' }] })
      const annShift = await assigned(setup.shifts[0]!.id, ann)
      const boShift = await assigned(extra!.id, bo)
      const swap = await ok(await json(ann.cookie, 'POST', shiftsApi.me.swap(annShift.assignment.id), { kind: 'trade' }))
      const offer = await ok(await json(bo.cookie, 'POST', shiftsApi.offers(swap.id), { assignmentId: boShift.assignment.id }))
      // Ann's shift went to Bo, Bo's never came back: half an exchange.
      await ok(await json(undefined, 'POST', '/api/test/stuck-swap', { swapId: swap.id, offerId: offer.id }))
      expect(await assignmentOf(bo, setup.shifts[0]!.id)).toBeDefined()
      expect((await json(ann.cookie, 'POST', shiftsApi.admin.cancelSwap(swap.id))).status).toBe(403)
      const cancelled = await ok(await json(staff.cookie, 'POST', shiftsApi.admin.cancelSwap(swap.id)))
      expect(cancelled.status).toBe('cancelled')
      expect(await assignmentOf(ann, setup.shifts[0]!.id)).toBeDefined()
      expect(await assignmentOf(bo, extra!.id)).toBeDefined()
      expect(await assignmentOf(bo, setup.shifts[0]!.id)).toBeUndefined()

      // A second swap stuck before anything moved: the owner withdraws it once it is stale.
      const again = await ok(await json(ann.cookie, 'POST', shiftsApi.me.swap(annShift.assignment.id)))
      const second = await ok(await json(bo.cookie, 'POST', shiftsApi.offers(again.id), {}))
      await ok(await json(undefined, 'POST', '/api/test/stuck-swap', { swapId: again.id, offerId: second.id, moved: false }))
      await ok(await json(ann.cookie, 'DELETE', shiftsApi.me.swap(annShift.assignment.id)))
      expect((await swapOf(setup.op.id, again.id)).status).toBe('cancelled')
      expect(await assignmentOf(ann, setup.shifts[0]!.id)).toBeDefined()
    })
  })

  describe('leads and eligibility', () => {
    it('gives leads their teams, the swaps waiting for them and the team view; others nothing', async () => {
      const setup = await newSetup({ approval: 'lead' })
      const [ann, bo, lead] = await Promise.all([user('Lann2'), user('Lbo2'), user('Llead2')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, bo)
      await addMember(setup.team.id, lead, 'lead')
      expect((await ok(await json(lead.cookie, 'GET', shiftsApi.me.leads)) as unknown as Json[]).map(item => item.teamId)).toEqual([setup.team.id])
      expect(await ok(await json(ann.cookie, 'GET', shiftsApi.me.leads))).toEqual([])
      const annShift = await assigned(setup.shifts[0]!.id, ann)
      const swap = await ok(await json(ann.cookie, 'POST', shiftsApi.me.swap(annShift.assignment.id)))
      const offer = await ok(await json(bo.cookie, 'POST', shiftsApi.offers(swap.id), {}))
      await ok(await json(ann.cookie, 'POST', shiftsApi.acceptOffer(swap.id, offer.id)))
      const pending = await ok(await json(lead.cookie, 'GET', `${shiftsApi.teams.swaps(setup.team.id)}?status=pending_approval`)) as unknown as Json[]
      expect(pending.map(item => item.id)).toEqual([swap.id])
      expect((await json(ann.cookie, 'GET', shiftsApi.teams.swaps(setup.team.id))).status).toBe(403)
      // The pending email points at the lead page (no site origin here: no link, but the template is the pending one).
      expect((await getEmailsTo(lead.email)).map(email => email.template?.name)).toContain('shifts-swap-pending')
      // The schedule forms read the teams through shifts: `shifts:manage` is enough.
      const manager = await user('Lmgr', 'mgr.test')
      const teams = await ok(await json(manager.cookie, 'GET', shiftsApi.admin.teams(setup.op.id))) as unknown as Json[]
      expect(teams[0]).toMatchObject({ id: setup.team.id, kind: 'bar', ladder: { leadFrom: 'lead' } })
    })

    it('checks eligibility for the role picked, and copies roles only onto a ladder that has them', async () => {
      const setup = await newSetup()
      const role = await ok(await json(staff.cookie, 'POST', shiftsApi.admin.roles(setup.schedule.id), { teamId: setup.team.id, teamRole: 'lead', name: 'Lead' }))
      const vol = await user('Evol')
      await addMember(setup.team.id, vol)
      const plain = await ok(await json(staff.cookie, 'GET', shiftsApi.admin.candidates(setup.shifts[0]!.id))) as unknown as Json[]
      expect(plain.find(item => item.userId === vol.id)).toMatchObject({ eligible: true })
      const asBa = await ok(await json(staff.cookie, 'GET', `${shiftsApi.admin.candidates(setup.shifts[0]!.id)}?shiftRoleId=${role.id}`)) as unknown as Json[]
      expect(asBa.find(item => item.userId === vol.id)).toMatchObject({ eligible: false, reason: 'role' })

      // A team of the same name but another kind, whose ladder has no `lead`: the role comes over without its minimum.
      await ok(await json(staff.cookie, 'PUT', teamsApi.admin.ladder('firstaid'), { roles: [{ key: 'helper', label: 'Helper' }], leadFrom: null }))
      const next = await createOperation()
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.teams, { ownerType: 'operation', ownerId: next.id, kind: 'firstaid', name: setup.team.name }))
      const target = await createSchedule(next.id)
      const copied = await ok(await json(staff.cookie, 'POST', shiftsApi.admin.copyFrom(target.id), { scheduleId: setup.schedule.id, offsetDays: 0 }))
      expect(copied).toMatchObject({ roles: 1, changedRoleIds: [role.id] })
      const roles = await ok(await json(staff.cookie, 'GET', shiftsApi.admin.roles(target.id))) as unknown as Json[]
      expect(roles[0]).toMatchObject({ teamRole: null })
    })

    it('gives no pass and no check-in to somebody whose membership stopped granting, and cancels their future shifts', async () => {
      const setup = await newSetup()
      const [ann, lead] = await Promise.all([user('Iann'), user('Ilead')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, lead, 'lead')
      const now = await assigned(setup.shifts[0]!.id, ann)
      const later = await assigned(setup.shifts[1]!.id, ann)
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(-HOUR / 6), endsAt: iso(3 * HOUR) })
      const { code } = await ok(await json(ann.cookie, 'GET', shiftsApi.me.pass(now.assignment.id)))
      expect(code).toBeTruthy()
      // The membership stops granting (a status, not a removal): teams fires no hook for it.
      await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.member(setup.team.id, ann.id), { status: 'inactive' }))
      await expectApiError(json(lead.cookie, 'POST', shiftsApi.teams.checkIn(setup.team.id), { code }), 409, 'not_eligible')
      expect(await ok(await json(ann.cookie, 'GET', shiftsApi.me.pass(now.assignment.id)))).toMatchObject({ available: false, eligible: false, code: null })
      expect((await myShifts(ann)).map(item => item.assignment.id)).toEqual([now.assignment.id])
      expect((await getHooks()).find(hook => hook.assignmentId === later.assignment.id && hook.status === 'cancelled')).toBeDefined()
    })

    it('answers the pass read-only; settling it (a POST) cancels the future shifts of somebody who lost their role', async () => {
      const setup = await newSetup()
      const [ann, bo] = await Promise.all([user('Sann'), user('Sbo')])
      await addMember(setup.team.id, ann)
      const now = await assigned(setup.shifts[0]!.id, ann)
      const later = await assigned(setup.shifts[1]!.id, ann)
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(-HOUR / 6), endsAt: iso(3 * HOUR) })
      // The membership stops granting without a hook (teams' own routes fire one, which cancels the shifts at once).
      await setMemberStatus(setup.team.id, ann.id, 'inactive')
      // Reading the pass, twice, changes nothing.
      for (let index = 0; index < 2; index++) {
        expect(await ok(await json(ann.cookie, 'GET', shiftsApi.me.pass(now.assignment.id)))).toMatchObject({ available: false, eligible: false, code: null, perks: [] })
      }
      expect((await myShifts(ann)).map(item => item.assignment.id).sort()).toEqual([now.assignment.id, later.assignment.id].sort())
      expect((await getHooks()).find(hook => hook.assignmentId === later.assignment.id && hook.status === 'cancelled')).toBeUndefined()
      // Only the person settles their own pass.
      expect((await json(bo.cookie, 'POST', shiftsApi.me.settle(now.assignment.id))).status).toBe(404)
      expect(await ok(await json(ann.cookie, 'POST', shiftsApi.me.settle(now.assignment.id)))).toMatchObject({ available: false, eligible: false, code: null })
      expect((await myShifts(ann)).map(item => item.assignment.id)).toEqual([now.assignment.id])
      expect((await getHooks()).find(hook => hook.assignmentId === later.assignment.id && hook.status === 'cancelled')).toBeDefined()
    })
  })

  // --- Extras: reminders, the calendar feed, broadcasts and perks ----------------------------------------------------
  // The reminder tests use their own far-away years (2031, 2032) and a fake `now`, so the shifts of the other tests (2027
  // and today) never fall into a run.

  describe('reminders', () => {
    const remindersOf = async (who: Session) => (await getEmailsTo(who.email)).filter(email => email.template?.name === 'shifts-reminder')
    const moveTo = (shiftId: string, day: string, from: string, to: string) => patchShift(shiftId, { startsAt: `${day}T${from}:00.000Z`, endsAt: `${day}T${to}:00.000Z` })
    const reminderHooks = async (who: Session) => (await getHooks()).filter(hook => hook.name === 'reminder:sent' && hook.userId === who.id)

    it('sends one reminder per offset to people who still hold a place on a published shift, by SMS only with the option and a phone number', async () => {
      const setup = await newSetup()
      const draft = await newSetup({}, { publish: false })
      const [ann, bo, cy, eli, fay, dee] = await Promise.all([user('Rann'), user('Rbo'), user('Rcy'), user('Reli'), user('Rfay'), user('Rdee')])
      for (const who of [ann, bo, cy, eli, fay]) await addMember(setup.team.id, who)
      await addMember(draft.team.id, dee)
      await moveTo(setup.shifts[0]!.id, '2031-03-10', '10:00', '14:00')
      await moveTo(setup.shifts[1]!.id, '2031-03-10', '15:00', '19:00')
      await moveTo(draft.shifts[0]!.id, '2031-03-10', '10:00', '14:00')
      await assigned(setup.shifts[0]!.id, ann)
      await assigned(setup.shifts[0]!.id, bo)
      const cancelled = await assigned(setup.shifts[0]!.id, cy)
      await ok(await json(staff.cookie, 'DELETE', shiftsApi.admin.assignment(cancelled.assignment.id)))
      await assigned(setup.shifts[0]!.id, eli)
      await assigned(draft.shifts[0]!.id, dee)
      await assigned(setup.shifts[1]!.id, fay)
      // Eli's membership stops granting without a hook: the assignment stays, but the person is not eligible any more.
      await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.member(setup.team.id, eli.id), { status: 'inactive' }))
      await setPhone(ann.id, '+4511111111')
      await setPhone(fay.id, '+4522222222')
      // SMS is off until a person chooses it.
      await optInSms(ann.cookie)
      await optInSms(fay.cookie)

      // 26 hours ahead: nothing is inside the largest offset yet.
      expect(await runReminders('2031-03-09T08:00:00.000Z')).toEqual({ checked: 0, sent: 0, spent: 0 })

      // 24 hours ahead of the first shift: Ann and Bo get the day-before reminder; Eli (his membership stopped granting, which
      // cancels his assignment), Cy (cancelled) and Dee (a draft schedule) get nothing.
      expect(await runReminders('2031-03-09T10:00:00.000Z')).toEqual({ checked: 2, sent: 2, spent: 0 })
      for (const who of [ann, bo]) {
        const sent = await remindersOf(who)
        expect(sent).toHaveLength(1)
        expect(sent[0]).toMatchObject({ subject: 'Reminder: your shift starts in a day', template: { name: 'shifts-reminder', locale: 'en' } })
      }
      for (const who of [cy, eli, dee]) expect(await remindersOf(who)).toHaveLength(0)
      // SMS is on in this fixture: Ann has a phone number, Bo has none.
      expect(await getSmsTo('+4511111111')).toHaveLength(1)
      expect((await getSmsTo('+4511111111'))[0]!.body).toContain('starts in a day')
      expect(await reminderHooks(ann)).toMatchObject([{ offset: 1440, channels: ['email', 'sms'], eventless: true }])
      expect(await reminderHooks(bo)).toMatchObject([{ offset: 1440, channels: ['email'], eventless: true }])
      // A second run claims nothing again.
      expect(await runReminders('2031-03-09T10:00:00.000Z')).toMatchObject({ sent: 0 })
      expect(await remindersOf(ann)).toHaveLength(1)

      // Fay's first shift is later: her reminder goes out as an email only when the run overrides SMS off.
      expect(await runReminders('2031-03-09T15:30:00.000Z', { sms: false })).toMatchObject({ sent: 1 })
      expect(await remindersOf(fay)).toHaveLength(1)
      expect(await getSmsTo('+4522222222')).toHaveLength(0)
      expect(await reminderHooks(fay)).toMatchObject([{ offset: 1440, channels: ['email'] }])

      // An hour and a half before: the second reminder for Ann and Bo, once.
      expect(await runReminders('2031-03-10T08:30:00.000Z')).toMatchObject({ sent: 2 })
      expect((await remindersOf(ann)).map(email => email.subject)).toEqual(['Reminder: your shift starts in a day', 'Reminder: your shift starts in 2 hours'])
      expect(await getSmsTo('+4511111111')).toHaveLength(2)
      expect(await runReminders('2031-03-10T08:30:00.000Z')).toMatchObject({ sent: 0 })
      expect(await remindersOf(ann)).toHaveLength(2)
      expect(await remindersOf(bo)).toHaveLength(2)

      // Fay's second reminder, with SMS on: she was already reminded a day ahead, so only the two-hour one is new.
      expect(await runReminders('2031-03-10T13:30:00.000Z')).toMatchObject({ sent: 1 })
      expect(await remindersOf(fay)).toHaveLength(2)
      expect(await getSmsTo('+4522222222')).toHaveLength(1)
      // Nothing for a shift that has started.
      expect(await runReminders('2031-03-10T10:30:00.000Z')).toMatchObject({ sent: 0 })
    })

    it('words the real time left, in the recipient\'s language, and survives a locale nobody knows', async () => {
      const setup = await newSetup()
      const [ann, bo, cy] = await Promise.all([user('Wann2'), user('Wbo2'), user('Wcy2')])
      for (const who of [ann, bo, cy]) await addMember(setup.team.id, who)
      await setLocale(bo.id, setup.team.id, 'da')
      await setLocale(cy.id, setup.team.id, 'not a locale!!')
      await moveTo(setup.shifts[0]!.id, '2034-02-07', '10:00', '14:00')
      for (const who of [ann, bo, cy]) await assigned(setup.shifts[0]!.id, who)
      // Three hours before: only the day-before offset is due, but the message says what is true.
      expect(await runReminders('2034-02-07T07:00:00.000Z')).toMatchObject({ sent: 3 })
      expect((await remindersOf(ann))[0]).toMatchObject({ subject: 'Reminder: your shift starts in 3 hours', template: { locale: 'en' } })
      expect((await remindersOf(bo))[0]).toMatchObject({ subject: 'Påmindelse: din vagt starter om 3 timer', text: expect.stringContaining('Hej'), template: { locale: 'da' } })
      // The garbage locale does not throw after the claim: the English text goes out.
      expect((await remindersOf(cy))[0]).toMatchObject({ subject: 'Reminder: your shift starts in 3 hours' })
      expect((await getHooks()).filter(hook => hook.name === 'reminder:sent' && hook.userId === cy.id)).toHaveLength(1)
    })

    it('writes in the user\'s own language first, then the member\'s, then English', async () => {
      const setup = await newSetup()
      const [dee, eve] = await Promise.all([user('Wdee2'), user('Weve2')])
      for (const who of [dee, eve]) await addMember(setup.team.id, who)
      // Dee chose Danish on her profile and has no member locale; Eve applied in Danish but chose English since.
      await setUserLocale(dee.id, 'da')
      await setLocale(eve.id, setup.team.id, 'da')
      await setUserLocale(eve.id, 'en')
      await moveTo(setup.shifts[0]!.id, '2034-03-07', '10:00', '14:00')
      for (const who of [dee, eve]) await assigned(setup.shifts[0]!.id, who)
      expect(await runReminders('2034-03-07T07:00:00.000Z')).toMatchObject({ sent: 2 })
      expect((await remindersOf(dee))[0]).toMatchObject({ subject: 'Påmindelse: din vagt starter om 3 timer', template: { locale: 'da' } })
      expect((await remindersOf(eve))[0]).toMatchObject({ subject: 'Reminder: your shift starts in 3 hours', template: { locale: 'en' } })
    })

    it('takes at most a batch per run, soonest first, and picks the rest up next time, beyond 100 due assignments', async () => {
      const setup = await newSetup()
      await moveTo(setup.shifts[0]!.id, '2033-04-05', '10:00', '14:00')
      await moveTo(setup.shifts[1]!.id, '2033-04-05', '11:00', '15:00')
      const seeded = await addBulkAssignments(setup.shifts[0]!.id, setup.team.id, 130, 'rem')
      expect(seeded.created).toBe(130)
      const later = await addBulkAssignments(setup.shifts[1]!.id, setup.team.id, 3, 'late')
      const reminded = async (emails: string[]) => (await Promise.all(emails.map(email => getEmailsTo(email)))).filter(sent => sent.some(item => item.template?.name === 'shifts-reminder')).length
      // The default batch is 100, soonest shift first: the 130 of the first shift split 100 + 30, and the later shift waits.
      const now = '2033-04-04T12:00:00.000Z'
      expect(await runReminders(now)).toEqual({ checked: 100, sent: 100, spent: 0 })
      expect(await reminded(seeded.emails)).toBe(100)
      expect(await reminded(later.emails)).toBe(0)
      // The 30 left of the first shift, then the 3 of the later one.
      expect(await runReminders(now)).toEqual({ checked: 33, sent: 33, spent: 0 })
      expect(await reminded(seeded.emails)).toBe(130)
      expect(await reminded(later.emails)).toBe(3)
      // Everything is claimed: nothing is left to look at, and nobody is reminded twice.
      expect(await runReminders(now)).toEqual({ checked: 0, sent: 0, spent: 0 })
      expect(await reminded(seeded.emails)).toBe(130)
      // A smaller batch for one run.
      const more = await addBulkAssignments(setup.shifts[1]!.id, setup.team.id, 5, 'more')
      expect(await runReminders(now, { batchSize: 2 })).toMatchObject({ checked: 2, sent: 2 })
      expect(await reminded(more.emails)).toBe(2)
    })

    it('sends one message when both offsets fall due together, and spends the larger one', async () => {
      const setup = await newSetup()
      const gus = await user('Rgus')
      await addMember(setup.team.id, gus)
      await moveTo(setup.shifts[0]!.id, '2032-05-04', '10:00', '14:00')
      await assigned(setup.shifts[0]!.id, gus)
      expect(await runReminders('2032-05-04T08:30:00.000Z')).toEqual({ checked: 1, sent: 1, spent: 1 })
      const sent = await getEmailsTo(gus.email)
      expect(sent.filter(email => email.template?.name === 'shifts-reminder').map(email => email.subject)).toEqual(['Reminder: your shift starts in 2 hours'])
      expect((await getHooks()).filter(hook => hook.name === 'reminder:sent' && hook.userId === gus.id)).toHaveLength(1)
      expect(await runReminders('2032-05-04T09:30:00.000Z')).toMatchObject({ sent: 0, spent: 0 })
    })
  })

  describe('calendar feed', () => {
    const mint = async (who: Session): Promise<Json> => ok(await json(who.cookie, 'POST', shiftsApi.me.feedToken))
    const fetchFeed = (token: string) => fetch(shiftsApi.feed(token))
    const unfold = (text: string) => text.replace(/\r\n /g, '')

    it('mints a secret URL once, replaces it on the next mint, and revokes it', async () => {
      const ann = await user('Fann')
      expect(await ok(await json(ann.cookie, 'GET', shiftsApi.me.feedToken))).toMatchObject({ active: false, prefix: null })
      const first = await mint(ann)
      expect(first.token).toMatch(/^sfk_/)
      expect(first.url).toMatch(/\/api\/shifts\/feed\/sfk_[\w-]+\.ics$/)
      expect(first.webcalUrl).toMatch(/^webcal:\/\/.+\.ics$/)
      expect(await ok(await json(ann.cookie, 'GET', shiftsApi.me.feedToken))).toMatchObject({ active: true, lastUsedAt: null, prefix: first.token.slice(0, 8) })

      // Public: no cookie, with and without the `.ics` suffix.
      const response = await fetchFeed(first.token)
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe('text/calendar; charset=utf-8')
      expect(response.headers.get('cache-control')).toBe('private, max-age=300')
      expect((await fetch(`/api/shifts/feed/${first.token}`)).status).toBe(200)
      expect((await ok(await json(ann.cookie, 'GET', shiftsApi.me.feedToken))).lastUsedAt).not.toBeNull()

      // A new one replaces the old one.
      const second = await mint(ann)
      expect(second.token).not.toBe(first.token)
      expect((await fetchFeed(first.token)).status).toBe(404)
      expect((await fetchFeed(second.token)).status).toBe(200)
      // Revoked: 404, and the status says so. Unknown secrets are 404 too.
      expect((await json(ann.cookie, 'DELETE', shiftsApi.me.feedToken)).status).toBe(204)
      expect((await fetchFeed(second.token)).status).toBe(404)
      expect(await ok(await json(ann.cookie, 'GET', shiftsApi.me.feedToken))).toMatchObject({ active: false })
      expect((await fetchFeed('sfk_unknown')).status).toBe(404)
    })

    it('lists my published, non-cancelled shifts as iCal, and nobody else\'s', async () => {
      const setup = await newSetup()
      const draft = await newSetup({}, { publish: false })
      const [ann, bo] = await Promise.all([user('Fann2'), user('Fbo2')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, bo)
      await addMember(draft.team.id, ann)
      const role = await ok(await json(staff.cookie, 'POST', shiftsApi.admin.roles(setup.schedule.id), { teamId: setup.team.id, name: { en: 'Bartender' } }))
      await patchShift(setup.shifts[0]!.id, { location: { name: 'Main bar' }, notes: 'Bring a black shirt' })
      const mine = await assigned(setup.shifts[0]!.id, ann, { shiftRoleId: role.id })
      const cancelled = await assigned(setup.shifts[1]!.id, ann)
      await ok(await json(staff.cookie, 'DELETE', shiftsApi.admin.assignment(cancelled.assignment.id)))
      const drafted = await assigned(draft.shifts[0]!.id, ann)
      const others = await assigned(setup.shifts[0]!.id, bo)

      const { token } = await mint(ann)
      const body = unfold(await (await fetchFeed(token)).text())
      expect(body.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
      expect(body.endsWith('END:VCALENDAR\r\n')).toBe(true)
      expect(body.match(/BEGIN:VEVENT/g)).toHaveLength(1)
      const teamName = setup.team.name.en ?? setup.team.name
      expect(body).toContain(`SUMMARY:${teamName} · Bartender\r\n`)
      expect(body).toContain('LOCATION:Main bar\r\n')
      expect(body).toContain(`UID:${mine.assignment.id}@shifts.frigear-nu\r\n`)
      expect(body).toContain('DTSTART:20270628T080000Z\r\n')
      expect(body).toContain('DTEND:20270628T120000Z\r\n')
      expect(body).toContain('DESCRIPTION:')
      for (const gone of [cancelled.assignment.id, drafted.assignment.id, others.assignment.id]) expect(body).not.toContain(gone)
      // Bo's feed has Bo's shift only.
      const boBody = unfold(await (await fetchFeed((await mint(bo)).token)).text())
      expect(boBody).toContain(others.assignment.id)
      expect(boBody).not.toContain(mine.assignment.id)
    })

    it('can only be managed with a session, never with a token', async () => {
      const ann = await user('Fann3')
      const token = await createToken(ann.cookie, ['shifts'])
      const bearer = apiClient({ bearer: token })
      await expectApiError(bearer.fetch('POST', shiftsApi.me.feedToken), 403, 'session_required')
      await expectApiError(bearer.fetch('GET', shiftsApi.me.feedToken), 403, 'session_required')
      await expectApiError(bearer.fetch('DELETE', shiftsApi.me.feedToken), 403, 'session_required')
      expect((await fetch(shiftsApi.me.feedToken)).status).toBe(401)
    })
  })

  describe('broadcasts', () => {
    const broadcast = (who: Session, body: Json) => json(who.cookie, 'POST', shiftsApi.admin.broadcasts, body)
    const emailsWith = async (who: Session, subject: string) => (await getEmailsTo(who.email)).filter(email => email.template?.name === 'shifts-broadcast' && (email.subject === subject || String(email.template.props?.subject) === subject))

    async function newBroadcastSetup() {
      const setup = await newSetup()
      const other = await createTeam(setup.op.id)
      const [ann, bo, lead, cy] = await Promise.all([user('Bann'), user('Bbo'), user('Blead'), user('Bcy')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, bo)
      await addMember(setup.team.id, lead, 'lead')
      await addMember(other.id, cy)
      return { ...setup, other, ann, bo, lead, cy }
    }

    it('lets staff message the teams of an operation by email, in each person\'s locale, with SMS only on request', async () => {
      const setup = await newBroadcastSetup()
      const { ann, bo, lead, cy } = setup
      await setLocale(ann.id, setup.team.id, 'da')
      await setPhone(ann.id, '+4533333333')
      await optInSms(ann.cookie)
      const text = { subject: { en: 'Briefing', da: 'Briefing (dansk)' }, message: { en: 'Be there at nine', da: 'Mød op klokken ni' } }

      const sent = await ok(await broadcast(staff, { operationId: setup.op.id, audience: {}, ...text }))
      expect(sent).toMatchObject({ operationId: setup.op.id, teamId: null, shiftId: null, teamRole: null, channels: ['email'], recipientCount: 4, sentBy: staff.id, sent: { email: 4, sms: 0 } })
      expect((await emailsWith(ann, 'Briefing (dansk)'))[0]).toMatchObject({ template: { locale: 'da' }, text: expect.stringContaining('Mød op klokken ni') })
      expect((await emailsWith(bo, 'Briefing'))[0]).toMatchObject({ template: { locale: 'en' }, text: expect.stringContaining('Be there at nine') })
      for (const who of [lead, cy]) expect(await emailsWith(who, 'Briefing')).toHaveLength(1)
      // No SMS unless asked for.
      expect(await getSmsTo('+4533333333')).toHaveLength(0)
      expect((await getHooks()).filter(hook => hook.name === 'broadcast:sent' && hook.broadcastId === sent.id)).toMatchObject([{ recipientCount: 4, channels: ['email'], by: staff.id }])

      // SMS on purpose: people with a phone number get one in their locale; the rest only the email.
      const both = await ok(await broadcast(staff, { operationId: setup.op.id, channels: ['email', 'sms'], ...text, subject: { en: 'Door code', da: 'Dørkode' }, message: { en: 'It is 1234', da: 'Den er 1234' } }))
      expect(both).toMatchObject({ channels: ['email', 'sms'], sent: { email: 4, sms: 1 } })
      expect(await getSmsTo('+4533333333')).toMatchObject([{ body: 'Dørkode\nDen er 1234' }])

      // The history lists both (newest first; times are whole seconds, so the order inside one second is not asserted), for
      // staff with `shifts:broadcast` only.
      const history = await ok(await json(staff.cookie, 'GET', `${shiftsApi.admin.broadcasts}?operationId=${setup.op.id}`)) as unknown as Json[]
      expect(history.map(item => item.id).sort()).toEqual([both.id, sent.id].sort())
      expect(history.find(item => item.id === both.id)).toMatchObject({ channels: ['email', 'sms'], recipientCount: 4 })
      const manager = await user('Bmgr', 'mgr.test')
      expect((await json(manager.cookie, 'GET', `${shiftsApi.admin.broadcasts}?operationId=${setup.op.id}`)).status).toBe(403)
      expect((await broadcast(manager, { operationId: setup.op.id, ...text })).status).toBe(403)
      expect((await broadcast(ann, { operationId: setup.op.id, ...text })).status).toBe(403)
      // A coordinator may.
      const coordinator = await user('Bcoord', 'coord.test')
      expect((await broadcast(coordinator, { operationId: setup.op.id, audience: { teamId: setup.other.id }, ...text })).status).toBe(201)
    })

    it('narrows the audience to a team, a role and up, or the people on one shift, and refuses empty and huge ones', async () => {
      const setup = await newBroadcastSetup()
      const { ann, bo, lead, cy } = setup
      const text = { subject: 'Hi', message: 'Hello' }
      await assigned(setup.shifts[0]!.id, ann)
      await assigned(setup.shifts[0]!.id, bo)

      expect(await ok(await broadcast(staff, { operationId: setup.op.id, audience: { teamId: setup.team.id, teamRole: 'lead' }, ...text }))).toMatchObject({ recipientCount: 1, teamId: setup.team.id, teamRole: 'lead' })
      expect(await emailsWith(lead, 'Hi')).toHaveLength(1)
      expect(await ok(await broadcast(staff, { operationId: setup.op.id, audience: { teamId: setup.other.id }, ...text }))).toMatchObject({ recipientCount: 1 })
      expect(await emailsWith(cy, 'Hi')).toHaveLength(1)
      // The people on a shift, not the whole team.
      expect(await ok(await broadcast(staff, { operationId: setup.op.id, audience: { shiftId: setup.shifts[0]!.id }, ...text }))).toMatchObject({ recipientCount: 2, shiftId: setup.shifts[0]!.id, teamId: setup.team.id })
      expect(await emailsWith(lead, 'Hi')).toHaveLength(1)
      expect(await emailsWith(ann, 'Hi')).toHaveLength(1)

      await expectApiError(broadcast(staff, { operationId: setup.op.id, audience: { teamId: setup.other.id, teamRole: 'lead' }, ...text }), 400, 'audience_empty')
      // A team or a shift of another operation, and a role together with a shift: 400.
      const elsewhere = await newSetup()
      expect((await broadcast(staff, { operationId: setup.op.id, audience: { teamId: elsewhere.team.id }, ...text })).status).toBe(400)
      expect((await broadcast(staff, { operationId: setup.op.id, audience: { shiftId: elsewhere.shifts[0]!.id }, ...text })).status).toBe(400)
      expect((await broadcast(staff, { operationId: setup.op.id, audience: { shiftId: setup.shifts[0]!.id, teamRole: 'lead' }, ...text })).status).toBe(400)
      expect((await broadcast(staff, { operationId: setup.op.id, channels: ['push'], ...text })).status).toBe(400)
      expect((await broadcast(staff, { operationId: setup.op.id, subject: '', message: 'x' })).status).toBe(400)

      // 500 people is the cap.
      await addBulkMembers(setup.other.id, 500)
      await expectApiError(broadcast(staff, { operationId: setup.op.id, audience: { teamId: setup.other.id }, ...text }), 400, 'audience_too_large')
    })

    it('lets a lead message their own team only', async () => {
      const setup = await newBroadcastSetup()
      const { ann, lead, cy } = setup
      const text = { subject: 'Team news', message: 'Short briefing at nine' }
      const sent = await ok(await json(lead.cookie, 'POST', shiftsApi.teams.broadcasts(setup.team.id), text))
      expect(sent).toMatchObject({ operationId: setup.op.id, teamId: setup.team.id, recipientCount: 3, channels: ['email'], sentBy: lead.id })
      expect(await emailsWith(ann, 'Team news')).toHaveLength(1)
      expect(await emailsWith(cy, 'Team news')).toHaveLength(0)
      expect(await ok(await json(lead.cookie, 'POST', shiftsApi.teams.broadcasts(setup.team.id), { ...text, audience: { teamRole: 'lead' } }))).toMatchObject({ recipientCount: 1 })
      // Another team, another team through the audience, a volunteer, and a shift of another team: refused.
      expect((await json(lead.cookie, 'POST', shiftsApi.teams.broadcasts(setup.other.id), text)).status).toBe(403)
      expect((await json(lead.cookie, 'POST', shiftsApi.teams.broadcasts(setup.team.id), { ...text, audience: { teamId: setup.other.id } })).status).toBe(403)
      expect((await json(ann.cookie, 'POST', shiftsApi.teams.broadcasts(setup.team.id), text)).status).toBe(403)
      expect((await json(lead.cookie, 'POST', shiftsApi.teams.broadcasts(setup.team.id), { ...text, audience: { shiftId: (await bulk((await createSchedule(setup.op.id)).id, { teamId: setup.other.id, days: ['2027-06-28'], slots: [{ start: '10:00', end: '12:00' }] }))[0]!.id } })).status).toBe(400)
      // The lead's SMS needs asking for, too.
      await setPhone(ann.id, '+4544444444')
      await optInSms(ann.cookie)
      await ok(await json(lead.cookie, 'POST', shiftsApi.teams.broadcasts(setup.team.id), { ...text, channels: ['sms'] }))
      expect(await getSmsTo('+4544444444')).toHaveLength(1)
      // Staff reach every team through the lead route as well.
      expect((await json(staff.cookie, 'POST', shiftsApi.teams.broadcasts(setup.other.id), text)).status).toBe(201)
    })
  })

  describe('check-in modes', () => {
    const selfCheckIn = (who: Session, assignmentId: string, body: Json) => json(who.cookie, 'POST', shiftsApi.me.checkIn(assignmentId), body)
    const createStation = (scheduleId: string, teamId: string, name = `Station ${++counter}`): Promise<Json> => json(staff.cookie, 'POST', shiftsApi.admin.stations(scheduleId), { teamId, name }).then(ok)
    const patchSchedule = (scheduleId: string, body: Json) => json(staff.cookie, 'PATCH', shiftsApi.admin.schedule(scheduleId), body).then(ok)
    const statusOf = async (who: Session, shiftId: string) => (await assignmentOf(who, shiftId))?.assignment
    // The bar, and points about 100 m and 300 m north of it.
    const bar = { lat: 10.0167, lng: 20.0784 }
    const near = { latitude: 10.0176, longitude: 20.0784 }
    const far = { latitude: 10.0194, longitude: 20.0784 }

    it('station: a rotating code checks in once; an expired or forged one is refused, the previous window is accepted', async () => {
      const setup = await newSetup({ checkIn: { modes: ['station'] } })
      const other = await createTeam(setup.op.id)
      const [ann, bo, lead, otherLead] = await Promise.all([user('Sann'), user('Sbo'), user('Slead'), user('Sother')])
      for (const who of [ann, bo]) await addMember(setup.team.id, who)
      await addMember(setup.team.id, lead, 'lead')
      await addMember(other.id, otherLead, 'lead')
      for (const shift of setup.shifts) await patchShift(shift.id, { startsAt: iso(HOUR / 2), endsAt: iso(3 * HOUR) })
      const { assignment } = await assigned(setup.shifts[0]!.id, ann)
      const bos = await assigned(setup.shifts[1]!.id, bo)
      const station = await createStation(setup.schedule.id, setup.team.id)
      const otherStation = await createStation(setup.schedule.id, other.id)
      expect(station.id).toMatch(/^sst_/)
      // The fixture has a station key, and the schedule says so.
      expect(await ok(await json(staff.cookie, 'GET', shiftsApi.admin.schedule(setup.schedule.id)))).toMatchObject({ stationKeyConfigured: true })
      expect((await ok(await json(ann.cookie, 'GET', shiftsApi.me.pass(assignment.id)))).checkIn.modes).toEqual(['station', 'lead'])

      // The screen: the team's leads and staff, nobody else.
      const screen = await ok(await json(lead.cookie, 'GET', shiftsApi.stationToken(station.id)))
      expect(screen).toMatchObject({ station: { id: station.id, teamId: setup.team.id }, rotateSeconds: 30 })
      expect(screen.svg).toContain('<svg')
      expect((await json(ann.cookie, 'GET', shiftsApi.stationToken(station.id))).status).toBe(403)
      expect((await json(otherLead.cookie, 'GET', shiftsApi.stationToken(station.id))).status).toBe(403)
      expect((await ok(await json(lead.cookie, 'GET', shiftsApi.teams.stations(setup.team.id)))).map((item: Json) => item.id)).toEqual([station.id])

      // Forged or not a token: 400. Two windows old: 409. A station of another team: 409. Another mode: 409.
      const [stationId, window, signature] = screen.token.split('.')
      const forged = `${stationId}.${window}.${signature.slice(0, -2)}${signature.endsWith('AA') ? 'BB' : 'AA'}`
      await expectApiError(selfCheckIn(ann, assignment.id, { mode: 'station', token: forged }), 400, 'invalid_token')
      await expectApiError(selfCheckIn(ann, assignment.id, { mode: 'station', token: `${stationId}.${Number(window) + 1}.${signature}` }), 400, 'invalid_token')
      await expectApiError(selfCheckIn(ann, assignment.id, { mode: 'station', token: 'not-a-token' }), 400, 'invalid_token')
      await expectApiError(selfCheckIn(ann, assignment.id, { mode: 'station', token: (await stationToken(station.id, -2)).token }), 409, 'token_expired')
      await expectApiError(selfCheckIn(ann, assignment.id, { mode: 'station', token: (await stationToken(otherStation.id)).token }), 409, 'wrong_station')
      await expectApiError(selfCheckIn(ann, assignment.id, { mode: 'location', ...near, accuracy: 10 }), 409, 'mode_disabled')
      // Somebody else's assignment is not found.
      await expectApiError(selfCheckIn(bo, assignment.id, { mode: 'station', token: screen.token }), 404)
      expect((await statusOf(ann, setup.shifts[0]!.id))?.status).toBe('assigned')

      // The previous window still works, once; a replay changes nothing.
      const first = await ok(await selfCheckIn(ann, assignment.id, { mode: 'station', token: (await stationToken(station.id, -1)).token }))
      expect(first).toMatchObject({ ok: true, alreadyCheckedIn: false, method: 'station', assignment: { status: 'attended', checkedInBy: ann.id, checkInMethod: 'station' } })
      const replay = await ok(await selfCheckIn(ann, assignment.id, { mode: 'station', token: (await stationToken(station.id, -1)).token }))
      expect(replay).toMatchObject({ alreadyCheckedIn: true, checkedInAt: first.checkedInAt })
      const marked = (await getHooks()).filter(hook => hook.name === 'attendance:marked' && hook.assignmentId === assignment.id)
      expect(marked).toMatchObject([{ by: ann.id, method: 'station' }])

      // The current token works for another person of the team too: single use is per person and shift.
      expect(await ok(await selfCheckIn(bo, bos.assignment.id, { mode: 'station', token: screen.token }))).toMatchObject({ alreadyCheckedIn: false })
    })

    it('station: without a station key the key derived from the app secret signs; codes of the station key no longer verify', async () => {
      const setup = await newSetup({ checkIn: { modes: ['station'] } })
      const [ann, lead] = await Promise.all([user('Aann'), user('Alead')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, lead, 'lead')
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(HOUR / 2), endsAt: iso(3 * HOUR) })
      const { assignment } = await assigned(setup.shifts[0]!.id, ann)
      const station = await createStation(setup.schedule.id, setup.team.id)
      const signedWithOwnKey = (await stationToken(station.id)).token

      await setStationKey(false, { appSecret: true })
      try {
        expect(await ok(await json(staff.cookie, 'GET', shiftsApi.admin.schedule(setup.schedule.id)))).toMatchObject({ stationKeyConfigured: true })
        expect((await ok(await json(ann.cookie, 'GET', shiftsApi.me.pass(assignment.id)))).checkIn.modes).toEqual(['station', 'lead'])
        // Another key signs: a code of the station key is not one any more, the screen's code is.
        await expectApiError(selfCheckIn(ann, assignment.id, { mode: 'station', token: signedWithOwnKey }), 400, 'invalid_token')
        const screen = await ok(await json(lead.cookie, 'GET', shiftsApi.stationToken(station.id)))
        expect(screen.token).not.toBe(signedWithOwnKey)
        expect(await ok(await selfCheckIn(ann, assignment.id, { mode: 'station', token: screen.token }))).toMatchObject({ method: 'station', assignment: { status: 'attended' } })
      }
      finally {
        await setStationKey(true)
      }
    })

    it('station: without a station key or an app secret the screen and the check-in answer not_configured; the other modes keep working', async () => {
      const setup = await newSetup({ checkIn: { modes: ['station', 'location'], location: { point: bar } } })
      const [ann, lead] = await Promise.all([user('Kann'), user('Klead')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, lead, 'lead')
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(HOUR / 2), endsAt: iso(3 * HOUR) })
      const { assignment } = await assigned(setup.shifts[0]!.id, ann)
      const station = await createStation(setup.schedule.id, setup.team.id)
      const signed = (await stationToken(station.id)).token

      await setStationKey(false)
      try {
        // Staff see that the key is missing; stations can still be set up ahead of it.
        expect(await ok(await json(staff.cookie, 'GET', shiftsApi.admin.schedule(setup.schedule.id)))).toMatchObject({ stationKeyConfigured: false })
        expect((await ok(await json(staff.cookie, 'GET', shiftsApi.admin.schedules))).find((item: Json) => item.id === setup.schedule.id)).toMatchObject({ stationKeyConfigured: false })
        expect((await createStation(setup.schedule.id, setup.team.id)).id).toMatch(/^sst_/)
        // The screen and a station check-in: 501, even with a code signed while the key was there.
        await expectApiError(json(lead.cookie, 'GET', shiftsApi.stationToken(station.id)), 501, 'not_configured')
        await expectApiError(selfCheckIn(ann, assignment.id, { mode: 'station', token: signed }), 501, 'not_configured')
        await expectApiError(selfCheckIn(ann, assignment.id, { mode: 'station', token: 'not-a-token' }), 501, 'not_configured')
        // The pass leaves station out, so the page does not offer a scan; location still checks in.
        expect((await ok(await json(ann.cookie, 'GET', shiftsApi.me.pass(assignment.id)))).checkIn.modes).toEqual(['location', 'lead'])
        expect(await ok(await selfCheckIn(ann, assignment.id, { mode: 'location', ...near, accuracy: 20 }))).toMatchObject({ method: 'location', assignment: { status: 'attended' } })
      }
      finally {
        await setStationKey(true)
      }
      expect((await ok(await json(lead.cookie, 'GET', shiftsApi.stationToken(station.id)))).token).toMatch(/^sst_/)
    })

    it('location: inside the place with an accurate position; outside or inaccurate is refused; a team can override the place', async () => {
      const setup = await newSetup({ checkIn: { modes: ['location'], location: { point: bar } } })
      const other = await createTeam(setup.op.id)
      const [ann, bo] = await Promise.all([user('Lann'), user('Lbo')])
      await addMember(setup.team.id, ann)
      await addMember(other.id, bo)
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(HOUR / 2), endsAt: iso(3 * HOUR) })
      const { assignment } = await assigned(setup.shifts[0]!.id, ann)
      const boShift = await bulk(setup.schedule.id, { teamId: other.id, days: ['2027-06-28'], slots: [{ start: '10:00', end: '14:00' }] })
      await patchShift(boShift[0]!.id, { startsAt: iso(HOUR / 2), endsAt: iso(3 * HOUR) })
      const bos = await assigned(boShift[0]!.id, bo)

      // The pass says how I can check in.
      expect((await ok(await json(ann.cookie, 'GET', shiftsApi.me.pass(assignment.id)))).checkIn).toMatchObject({ modes: ['location', 'lead'], location: { point: bar } })
      await expectApiError(selfCheckIn(ann, assignment.id, { mode: 'location', ...far, accuracy: 10 }), 409, 'outside_location')
      await expectApiError(selfCheckIn(ann, assignment.id, { mode: 'location', ...near, accuracy: 151 }), 409, 'inaccurate_position')
      await expectApiError(selfCheckIn(ann, assignment.id, { mode: 'station', token: 'x' }), 409, 'mode_disabled')
      await expectApiError(selfCheckIn(ann, assignment.id, { mode: 'location', latitude: 91, longitude: 0, accuracy: 1 }), 400)
      expect(await ok(await selfCheckIn(ann, assignment.id, { mode: 'location', ...near, accuracy: 20 }))).toMatchObject({ method: 'location', assignment: { status: 'attended' } })

      // The other team's override: a wider circle around the far point.
      await expectApiError(selfCheckIn(bo, bos.assignment.id, { mode: 'location', ...far, accuracy: 300 }), 409, 'inaccurate_position')
      await patchSchedule(setup.schedule.id, { checkIn: { modes: ['location'], location: { point: bar }, teams: { [other.id]: { location: { point: { lat: far.latitude, lng: far.longitude }, radiusMeters: 400 } } } } })
      expect(await ok(await selfCheckIn(bo, bos.assignment.id, { mode: 'location', ...far, accuracy: 300 }))).toMatchObject({ method: 'location' })
      // An override must name a team of the operation.
      expect((await json(staff.cookie, 'PATCH', shiftsApi.admin.schedule(setup.schedule.id), { checkIn: { modes: ['location'], teams: { tea_nope: { modes: ['station'] } } } })).status).toBe(400)
    })

    it('daily: the first check-in of the day also checks in the other shifts whose check-in is open, not later ones', async () => {
      const setup = await newSetup({ checkIn: { modes: ['location', 'daily'], location: { point: bar } } })
      const ann = await user('Dann')
      await addMember(setup.team.id, ann)
      const third = await bulk(setup.schedule.id, { teamId: setup.team.id, days: ['2027-06-29'], slots: [{ start: '10:00', end: '14:00' }] })
      // Started a while ago, starting within the hour (open), and later today (not open yet). Near midnight the later one
      // may fall on the next day: it is left out either way.
      const now = Date.now()
      const starts = [-20 * 60_000, 50 * 60_000, 90 * 60_000]
      const ids = [setup.shifts[0]!.id, setup.shifts[1]!.id, third[0]!.id]
      for (const [index, id] of ids.entries()) await patchShift(id, { startsAt: iso(starts[index]!), endsAt: iso(starts[index]! + HOUR) })
      const mine: Json[] = []
      for (const id of ids) mine.push((await assigned(id, ann)).assignment)

      const answer = await ok(await selfCheckIn(ann, mine[0]!.id, { mode: 'location', ...near, accuracy: 10 }))
      // Near midnight the second shift falls on the next day and is left out.
      if (dayKey(new Date(now + starts[0]!), 'Europe/Berlin') === dayKey(new Date(now + starts[1]!), 'Europe/Berlin')) {
        expect(answer.alsoCheckedIn).toEqual([mine[1]!.id])
        expect(await statusOf(ann, ids[1]!)).toMatchObject({ status: 'attended', checkInMethod: 'daily' })
      }
      expect(answer.alsoCheckedIn).not.toContain(mine[2]!.id)
      expect((await statusOf(ann, ids[2]!))?.status).toBe('assigned')
    })
  })

  describe('automation and earned perks', () => {
    const createPerk = (operationId: string, body: Json = {}): Promise<Json> => json(staff.cookie, 'POST', shiftsApi.admin.perks(operationId), { name: { en: 'Beer', da: 'Øl' }, voucherType: 'beer', quantity: 2, ...body }).then(ok)
    const earnedOf = async (who: Session, status?: string): Promise<Json[]> => (await ok(await json(who.cookie, 'GET', status ? `${shiftsApi.me.earnedPerks}?status=${status}` : shiftsApi.me.earnedPerks))).items
    const claim = (who: Session, id: string, body: Json = { client: 'vouchers-app' }) => json(who.cookie, 'POST', shiftsApi.me.claimEarnedPerk(id), body)
    const passOf = (who: Session, assignmentId: string): Promise<Json> => json(who.cookie, 'GET', shiftsApi.me.pass(assignmentId)).then(ok)

    /** A team with a lead and two volunteers on its first shift, which runs now and ends `endsIn` from now. */
    async function running(schedule: Json = {}, endsIn = 2 * HOUR) {
      const setup = await newSetup(schedule)
      const [ann, bo, lead] = await Promise.all([user('Gann'), user('Gbo'), user('Glead')])
      for (const who of [ann, bo]) await addMember(setup.team.id, who)
      await addMember(setup.team.id, lead, 'lead')
      const shiftId = setup.shifts[0]!.id
      await patchShift(shiftId, { startsAt: iso(-HOUR), endsAt: iso(endsIn) })
      const annA = (await assigned(shiftId, ann)).assignment
      const boA = (await assigned(shiftId, bo)).assignment
      return { ...setup, ann, bo, lead, shiftId, annA, boA }
    }
    const checkInByLead = async (lead: Session, teamId: string, who: Session, assignmentId: string) => {
      const { code } = await passOf(who, assignmentId)
      return ok(await json(lead.cookie, 'POST', shiftsApi.teams.checkIn(teamId), { code }))
    }

    it('lets staff manage perks: a voucher type and a quantity, a team of the operation, staff only, no delete once earned', async () => {
      const setup = await newSetup()
      const perk = await createPerk(setup.op.id)
      expect(perk).toMatchObject({ voucherType: 'beer', quantity: 2, teamId: null, earned: 0 })
      expect(perk.kind).toBeUndefined()
      expect((await json(staff.cookie, 'POST', shiftsApi.admin.perks(setup.op.id), { name: 'X' })).status).toBe(400)
      expect((await json(staff.cookie, 'POST', shiftsApi.admin.perks(setup.op.id), { name: 'X', voucherType: 'beer', quantity: 0 })).status).toBe(400)
      const foreign = await createTeam((await createOperation()).id)
      expect((await json(staff.cookie, 'POST', shiftsApi.admin.perks(setup.op.id), { name: 'X', voucherType: 'beer', teamId: foreign.id })).status).toBe(400)
      expect(await ok(await json(staff.cookie, 'PATCH', shiftsApi.admin.perk(perk.id), { quantity: 3 }))).toMatchObject({ quantity: 3 })
      const volunteer = await user('Pvol')
      expect((await json(volunteer.cookie, 'POST', shiftsApi.admin.perks(setup.op.id), { name: 'X', voucherType: 'beer' })).status).toBe(403)
      expect((await json(staff.cookie, 'DELETE', shiftsApi.admin.perk(perk.id))).status).toBe(204)
    })

    it('gives out perks at the end of a shift to everyone attended, exactly once when the task runs twice, and shows it on the pass', async () => {
      const setup = await running({}, 10 * 60_000)
      const perk = await createPerk(setup.op.id)
      const other = await createTeam(setup.op.id)
      await createPerk(setup.op.id, { teamId: other.id, voucherType: 'meal', name: 'Meal' })
      expect((await passOf(setup.ann, setup.annA.id)).perks).toEqual([{ perkId: perk.id, name: { en: 'Beer', da: 'Øl' }, voucherType: 'beer', quantity: 2, status: 'upcoming' }])
      await checkInByLead(setup.lead, setup.team.id, setup.ann, setup.annA.id)

      // Before the end nothing is earned.
      await runCloseShifts(new Date().toISOString())
      expect(await earnedOf(setup.ann)).toEqual([])
      const end = new Date(Date.now() + 11 * 60_000).toISOString()
      await runCloseShifts(end)
      await runCloseShifts(end)
      const earned = await earnedOf(setup.ann)
      expect(earned).toEqual([{
        id: expect.stringMatching(/^spg_/),
        voucherType: 'beer',
        quantity: 2,
        perkName: 'Beer',
        earnedAt: expect.any(String),
        claimedAt: null,
        shift: { id: setup.shiftId, startsAt: expect.any(String), endsAt: expect.any(String), teamName: setup.team.name.en ?? setup.team.name, operationName: setup.op.name.en },
      }])
      // In the caller's language.
      const danish = await (await fetch(shiftsApi.me.earnedPerks, { headers: { 'cookie': setup.ann.cookie, 'accept-language': 'da-DK,da;q=0.9' } })).json() as Json
      expect(danish.items[0].perkName).toBe('Øl')
      expect((await getHooks()).filter(hook => hook.name === 'perk:earned' && hook.assignmentId === setup.annA.id)).toHaveLength(1)
      // Bo never checked in: nothing earned. The shift's state on Ann's pass.
      expect(await earnedOf(setup.bo)).toEqual([])
      expect((await passOf(setup.ann, setup.annA.id)).perks[0]).toMatchObject({ status: 'earned' })
      // The perk was earned now: it cannot be deleted.
      await expectApiError(json(staff.cookie, 'DELETE', shiftsApi.admin.perk(perk.id)), 409, 'perk_already_earned')
    })

    it('claims idempotently, revokes an unclaimed earned perk on a no-show, brings it back on attended, and keeps a claimed one', async () => {
      const setup = await running()
      await createPerk(setup.op.id)
      await checkInByLead(setup.lead, setup.team.id, setup.ann, setup.annA.id)
      // The shift ends; a lead marking it attended after the end gives them out at once (here Bo, who never checked in).
      await patchShift(setup.shiftId, { startsAt: iso(-3 * HOUR), endsAt: iso(-HOUR) })
      await ok(await json(setup.lead.cookie, 'POST', shiftsApi.attended(setup.boA.id)))
      const [boEarned] = await earnedOf(setup.bo)
      expect(boEarned).toMatchObject({ voucherType: 'beer' })
      // Ann's comes with the task.
      await runCloseShifts(new Date().toISOString())
      const [earned] = await earnedOf(setup.ann)

      // A flip to no-show revokes the unclaimed earned perk; claiming it is a 409.
      await ok(await json(setup.lead.cookie, 'POST', shiftsApi.noShow(setup.annA.id)))
      expect(await earnedOf(setup.ann, 'all')).toEqual([])
      await expectApiError(claim(setup.ann, earned.id), 409, 'perk_revoked')
      expect((await getHooks()).filter(hook => hook.name === 'perk:revoked' && hook.earnedPerkId === earned.id)).toHaveLength(1)
      // Attended again: the same earned perk comes back.
      await ok(await json(setup.lead.cookie, 'POST', shiftsApi.attended(setup.annA.id)))
      expect((await earnedOf(setup.ann)).map(item => item.id)).toEqual([earned.id])

      // Claiming twice answers the same claimedAt; it moves from unclaimed to claimed.
      const claimed = await ok(await claim(setup.ann, earned.id))
      expect(claimed).toMatchObject({ id: earned.id, claimedAt: expect.any(String) })
      expect(await ok(await claim(setup.ann, earned.id, {}))).toMatchObject({ claimedAt: claimed.claimedAt })
      expect(await earnedOf(setup.ann)).toEqual([])
      expect((await earnedOf(setup.ann, 'claimed')).map(item => item.id)).toEqual([earned.id])
      // Somebody else's earned perk is not found, an unknown one neither.
      await expectApiError(claim(setup.bo, earned.id), 404, 'not_found')
      await expectApiError(claim(setup.ann, 'spg_unknown'), 404)

      // A claimed earned perk survives a no-show, and the lead sees it flagged.
      await ok(await json(setup.lead.cookie, 'POST', shiftsApi.noShow(setup.annA.id)))
      expect((await earnedOf(setup.ann, 'claimed')).map(item => item.id)).toEqual([earned.id])
      const exceptions = await ok(await json(setup.lead.cookie, 'GET', shiftsApi.teams.exceptions(setup.team.id))) as unknown as Json[]
      expect(exceptions.find(item => item.assignment.id === setup.annA.id)).toMatchObject({ kind: 'claimed_no_show' })
      expect((await json(setup.ann.cookie, 'GET', shiftsApi.teams.exceptions(setup.team.id))).status).toBe(403)
    })

    it('reads and claims with a token holding the perks scope, and nothing else', async () => {
      const setup = await running()
      await createPerk(setup.op.id)
      await checkInByLead(setup.lead, setup.team.id, setup.ann, setup.annA.id)
      await patchShift(setup.shiftId, { startsAt: iso(-3 * HOUR), endsAt: iso(-HOUR) })
      await runCloseShifts(new Date().toISOString())

      const perks = apiClient({ bearer: await createToken(setup.ann.cookie, ['perks']) })
      const { items } = await (await perks.fetch('GET', shiftsApi.me.earnedPerks)).json() as Json
      expect(items).toHaveLength(1)
      expect(await (await perks.fetch('POST', shiftsApi.me.claimEarnedPerk(items[0].id), { client: 'vouchers-app' })).json()).toMatchObject({ claimedAt: expect.any(String) })

      const readOnly = apiClient({ bearer: await createToken(setup.ann.cookie, ['perks:read']) })
      expect((await readOnly.fetch('GET', `${shiftsApi.me.earnedPerks}?status=all`)).status).toBe(200)
      await expectApiError(readOnly.fetch('POST', shiftsApi.me.claimEarnedPerk(items[0].id)), 403, 'insufficient_scope')
      const shiftsOnly = apiClient({ bearer: await createToken(setup.ann.cookie, ['shifts']) })
      await expectApiError(shiftsOnly.fetch('GET', shiftsApi.me.earnedPerks), 403, 'insufficient_scope')
      // Bo's token sees only Bo's earned perks.
      const bos = apiClient({ bearer: await createToken(setup.bo.cookie, ['perks']) })
      expect((await (await bos.fetch('GET', `${shiftsApi.me.earnedPerks}?status=all`)).json() as Json).items).toEqual([])
      await expectApiError(bos.fetch('POST', shiftsApi.me.claimEarnedPerk(items[0].id)), 404)
      expect((await fetch(shiftsApi.me.earnedPerks)).status).toBe(401)
    })

    it('marks auto no-shows as the system, only where it is on and after the minutes', async () => {
      const on = await running({ autoNoShow: true, autoNoShowMinutes: 30 })
      expect(on.schedule).toMatchObject({ autoNoShow: true, autoNoShowMinutes: 30 })
      const off = await running()
      expect(off.schedule).toMatchObject({ autoNoShow: false, autoNoShowMinutes: 30 })
      await checkInByLead(on.lead, on.team.id, on.bo, on.boA.id)
      // Twenty minutes after the start: not yet.
      await patchShift(on.shiftId, { startsAt: iso(-20 * 60_000), endsAt: iso(2 * HOUR) })
      await runCloseShifts(new Date().toISOString())
      expect((await assignmentOf(on.ann, on.shiftId))?.assignment.status).toBe('assigned')
      // Forty minutes after: Ann is a no-show, Bo (checked in) and the schedule without auto no-show are untouched.
      await runCloseShifts(new Date(Date.now() + 20 * 60_000).toISOString())
      expect((await assignmentOf(on.ann, on.shiftId))?.assignment.status).toBe('no_show')
      expect((await assignmentOf(on.bo, on.shiftId))?.assignment.status).toBe('attended')
      expect((await assignmentOf(off.ann, off.shiftId))?.assignment.status).toBe('assigned')
      const hooks = (await getHooks()).filter(hook => hook.assignmentId === on.annA.id)
      expect(hooks.find(hook => hook.name === 'attendance:marked')).toMatchObject({ status: 'no_show', by: null, auto: true, eventless: true })
      expect(hooks.find(hook => hook.name === 'assignment:changed' && hook.status === 'no_show')).toMatchObject({ auto: true })
      // Ann turns up late after all: a lead marks her attended, and the exceptions call her late.
      await ok(await json(on.lead.cookie, 'POST', shiftsApi.attended(on.annA.id)))
      const exceptions = await ok(await json(on.lead.cookie, 'GET', shiftsApi.teams.exceptions(on.team.id))) as unknown as Json[]
      expect(exceptions.find(item => item.assignment.id === on.annA.id)).toMatchObject({ kind: 'late' })
    })

    it('sends each lead one digest per run with the new exceptions, each exception once', async () => {
      const setup = await running({ autoNoShow: false })
      await patchShift(setup.shiftId, { startsAt: iso(-40 * 60_000), endsAt: iso(2 * HOUR) })
      await runCloseShifts(new Date().toISOString())
      const digests = (await getHooks()).filter(hook => hook.name === 'digest:sent' && hook.userId === setup.lead.id)
      expect(digests).toHaveLength(1)
      expect(digests[0]!.items!.sort()).toEqual([`not_checked_in:${setup.annA.id}`, `not_checked_in:${setup.boA.id}`].sort())
      const emails = await getEmailsTo(setup.lead.email)
      expect(emails).toHaveLength(1)
      expect(emails[0]!.subject).toBe('Shifts: 2 things to look at')
      // A second run sends nothing new; a lead's no-show of Ann is new and goes out once.
      await runCloseShifts(new Date().toISOString())
      await ok(await json(setup.lead.cookie, 'POST', shiftsApi.noShow(setup.annA.id)))
      await runCloseShifts(new Date().toISOString())
      await runCloseShifts(new Date().toISOString())
      const after = (await getHooks()).filter(hook => hook.name === 'digest:sent' && hook.userId === setup.lead.id)
      expect(after).toHaveLength(2)
      expect(after[1]!.items).toEqual([`no_show:${setup.annA.id}`])
      expect(await getEmailsTo(setup.lead.email)).toHaveLength(2)
      // The lead page opens on the exceptions.
      const exceptions = await ok(await json(setup.lead.cookie, 'GET', shiftsApi.teams.exceptions(setup.team.id))) as unknown as Json[]
      expect(exceptions.map(item => `${item.kind}:${item.assignment.id}`).sort()).toEqual([`no_show:${setup.annA.id}`, `not_checked_in:${setup.boA.id}`].sort())
    })
  })
  describe('extras after a handover', () => {
    const feedOf = async (who: Session) => (await (await fetch(shiftsApi.feed((await json(who.cookie, 'POST', shiftsApi.me.feedToken).then(ok)).token))).text()).replace(/\r\n /g, '')
    const handOver = async (from: Session, to: Session, assignmentId: string, give?: string) => {
      const swap = await ok(await json(from.cookie, 'POST', shiftsApi.me.swap(assignmentId), give ? { kind: 'trade' } : { kind: 'release' }))
      const offer = await ok(await json(to.cookie, 'POST', shiftsApi.offers(swap.id), give ? { assignmentId: give } : {}))
      await ok(await json(from.cookie, 'POST', shiftsApi.acceptOffer(swap.id, offer.id)))
    }

    it('moves a released or traded shift between the two people\'s feeds', async () => {
      const setup = await newSetup()
      const [ann, bo, cy] = await Promise.all([user('Zann'), user('Zbo'), user('Zcy')])
      for (const who of [ann, bo, cy]) await addMember(setup.team.id, who)
      const annShift = await assigned(setup.shifts[0]!.id, ann)
      const boShift = await assigned(setup.shifts[1]!.id, bo)
      expect(await feedOf(ann)).toContain(annShift.assignment.id)
      expect(await feedOf(bo)).not.toContain(annShift.assignment.id)
      // A release: the assignment (same id, so the same event) is now in the taker's feed and gone from the giver's.
      await handOver(ann, cy, annShift.assignment.id)
      expect(await feedOf(ann)).not.toContain(annShift.assignment.id)
      expect(await feedOf(cy)).toContain(annShift.assignment.id)
      // A trade: the two assignments change feeds.
      await handOver(bo, cy, boShift.assignment.id, annShift.assignment.id)
      const [boFeed, cyFeed] = [await feedOf(bo), await feedOf(cy)]
      expect(boFeed).toContain(annShift.assignment.id)
      expect(boFeed).not.toContain(boShift.assignment.id)
      expect(cyFeed).toContain(boShift.assignment.id)
      expect(cyFeed).not.toContain(annShift.assignment.id)
    })

    it('reminds the new owner again after a handover, of the offset the old owner already got and of the later ones', async () => {
      const setup = await newSetup()
      const [ann, bo] = await Promise.all([user('Yann'), user('Ybo')])
      for (const who of [ann, bo]) await addMember(setup.team.id, who)
      await patchShift(setup.shifts[0]!.id, { startsAt: '2035-01-10T10:00:00.000Z', endsAt: '2035-01-10T14:00:00.000Z' })
      const annShift = await assigned(setup.shifts[0]!.id, ann)
      const reminders = async (who: Session) => (await getEmailsTo(who.email)).filter(email => email.template?.name === 'shifts-reminder')
      expect(await runReminders('2035-01-09T10:00:00.000Z')).toMatchObject({ sent: 1 })
      expect(await reminders(ann)).toHaveLength(1)
      await handOver(ann, bo, annShift.assignment.id)
      // The claims of the assignment go with the handover: the new owner gets the reminder of the offset that is due now
      // (worded with the real time left)...
      expect(await runReminders('2035-01-09T12:00:00.000Z')).toMatchObject({ sent: 1 })
      expect((await reminders(bo)).map(email => email.subject)).toEqual(['Reminder: your shift starts in 22 hours'])
      expect(await runReminders('2035-01-09T12:00:00.000Z')).toMatchObject({ sent: 0 })
      // ...and the next offset too; the old owner gets nothing more.
      expect(await runReminders('2035-01-10T08:30:00.000Z')).toMatchObject({ sent: 1 })
      expect(await reminders(bo)).toHaveLength(2)
      expect(await reminders(ann)).toHaveLength(1)
    })

    it('gives the perk to whoever attends the shift after a handover', async () => {
      const setup = await newSetup()
      const [ann, cy, lead] = await Promise.all([user('Xann'), user('Xcy'), user('Xlead')])
      for (const who of [ann, cy]) await addMember(setup.team.id, who)
      await addMember(setup.team.id, lead, 'lead')
      await json(staff.cookie, 'POST', shiftsApi.admin.perks(setup.op.id), { name: 'Meal', voucherType: 'meal' }).then(ok)
      // Open pass window, but not started yet: a started shift cannot be swapped.
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(HOUR / 2), endsAt: iso(3 * HOUR) })
      const annShift = await assigned(setup.shifts[0]!.id, ann)
      const passOf = async (who: Session, id: string) => json(who.cookie, 'GET', shiftsApi.me.pass(id)).then(ok)
      const oldCode = (await passOf(ann, annShift.assignment.id)).code

      await handOver(ann, cy, annShift.assignment.id)
      // The handover issued a new code: the old pass no longer works.
      await expectApiError(json(lead.cookie, 'POST', shiftsApi.teams.checkIn(setup.team.id), { code: oldCode }), 404)
      const pass = await passOf(cy, annShift.assignment.id)
      expect(pass.perks).toMatchObject([{ status: 'upcoming', voucherType: 'meal' }])
      await ok(await json(lead.cookie, 'POST', shiftsApi.teams.checkIn(setup.team.id), { code: pass.code }))
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(-3 * HOUR), endsAt: iso(-HOUR) })
      await runCloseShifts(new Date().toISOString())
      const earnedOf = async (who: Session) => (await json(who.cookie, 'GET', shiftsApi.me.earnedPerks).then(ok)).items as Json[]
      expect(await earnedOf(cy)).toMatchObject([{ voucherType: 'meal', shift: { id: setup.shifts[0]!.id } }])
      expect(await earnedOf(ann)).toEqual([])
    })
  })

  describe('my teams on shift now', () => {
    it('lists my teams with a shift running, who is on them and the leads, names only', async () => {
      const setup = await newSetup()
      const [ann, lead, bystander, outsider] = await Promise.all([user('Ynann'), user('Ynlead'), user('Ynby'), user('Ynout')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, lead, 'lead')
      await addMember(setup.team.id, bystander)
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(-HOUR), endsAt: iso(HOUR) })
      await assigned(setup.shifts[0]!.id, ann)
      await assigned(setup.shifts[0]!.id, lead)

      // Somebody on the team who is not on the shift sees who is.
      const view = await ok(await json(bystander.cookie, 'GET', shiftsApi.me.now))
      expect(view.teams).toHaveLength(1)
      expect(view.teams[0]).toMatchObject({ operationId: setup.op.id, teamId: setup.team.id })
      expect(view.teams[0].people.map((person: Json) => person.userId).sort()).toEqual([ann.id, lead.id].sort())
      expect(view.teams[0].leads.map((person: Json) => person.userId)).toEqual([lead.id])
      // Names only: no email or phone number, not even for the lead.
      expect(JSON.stringify(view)).not.toContain(ann.email)
      expect(view.teams[0].people.every((person: Json) => person.email === undefined && person.phone === undefined)).toBe(true)
      // Somebody on no team of the operation, and staff who are not on one, see nothing.
      expect((await ok(await json(outsider.cookie, 'GET', shiftsApi.me.now))).teams).toEqual([])
      expect((await ok(await json(staff.cookie, 'GET', shiftsApi.me.now))).teams).toEqual([])
      // Anonymous: 401.
      expect((await json(undefined, 'GET', shiftsApi.me.now)).status).toBe(401)

      // Another team of the operation with a lead on shift is not mine: it is not listed.
      const other = await createTeam(setup.op.id)
      const otherLead = await user('Ynolead')
      await addMember(other.id, otherLead, 'lead')
      const [otherShift] = await bulk(setup.schedule.id, { teamId: other.id, days: ['2027-06-28'], slots: [{ start: '23:00', end: '23:30' }] })
      await patchShift(otherShift!.id, { startsAt: iso(-HOUR), endsAt: iso(HOUR) })
      await assigned(otherShift!.id, otherLead)
      expect((await ok(await json(bystander.cookie, 'GET', shiftsApi.me.now))).teams.map((team: Json) => team.teamId)).toEqual([setup.team.id])
      expect((await ok(await json(staff.cookie, 'GET', shiftsApi.now(setup.op.id)))).teams).toHaveLength(2)

      // A shift that has not started is not "now".
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(2 * HOUR), endsAt: iso(3 * HOUR) })
      expect((await ok(await json(bystander.cookie, 'GET', shiftsApi.me.now))).teams).toEqual([])
    })
  })

  describe('dashboard items (installed in this fixture)', () => {
    it('renders the items of operations, crew, teams and shifts on crew.home, in their order', async () => {
      const volunteer = await user('Dashvol')
      const html = await (await fetch('/dashboard-test', { headers: { cookie: volunteer.cookie } })).text()
      const rendered = html.slice(0, html.indexOf('<script type="application/json"'))
      const frames = [...rendered.matchAll(/ data-dashboard-item="([^"]+)"/g)].map(match => match[1])
      // `operations.wristband` is an optional item: its frame is there, hidden until the person wears a band.
      expect(frames).toEqual(['crew.status', 'shifts.next', 'shifts.on-now', 'shifts.swaps', 'operations.wristband', 'operations.upcoming', 'teams.mine'])
      // Titles fall back to the plain `title` without translations; each frame has its own.
      for (const title of ['My crew status', 'My next shift', 'My team on shift now', 'Open swaps', 'Upcoming operations', 'My teams']) expect(rendered).toContain(title)
    }, 180_000)

    it('adds My shifts and Swaps to the crew home in the hub, and redirects /shifts and /shifts/swaps to them', async () => {
      const volunteer = await user('Tabvol')
      const home = await (await fetch('/dashboard/crew', { headers: { cookie: volunteer.cookie } })).text()
      const tabs = [...home.matchAll(/id="tab-crew\.dashboard-([\w-]+)"/g)].map(match => match[1])
      expect(tabs).toEqual(['overview', 'status', 'shifts', 'swaps'])
      const mine = await (await fetch('/dashboard/crew?tab=shifts', { headers: { cookie: volunteer.cookie } })).text()
      expect(mine).toContain('No shifts yet')
      const swaps = await (await fetch('/dashboard/crew?tab=swaps', { headers: { cookie: volunteer.cookie } })).text()
      expect(swaps).toContain('No open swaps for you')
      for (const [path, location] of [['/shifts', '/dashboard/crew?tab=shifts'], ['/shifts/swaps', '/dashboard/crew?tab=swaps']]) {
        const response = await fetch(path!, { redirect: 'manual' })
        expect(response.status, path).toBe(302)
        expect(response.headers.get('location'), path).toBe(location)
      }
    }, 180_000)

    it('shows one shift below the crew home in the hub, and sends the old /shifts/:assignmentId there', async () => {
      const volunteer = await user('Detailvol')
      const page = await (await fetch('/dashboard/crew/shifts/sha_missing', { headers: { cookie: volunteer.cookie } })).text()
      expect(page).toContain('This shift is not yours, or no longer exists')
      // The hub's layout: its navigation around the page.
      expect(page).toContain('aria-label="Dashboard navigation"')
      const response = await fetch('/shifts/sha_missing', { redirect: 'manual', headers: { cookie: volunteer.cookie } })
      expect(response.status).toBe(301)
      expect(response.headers.get('location')).toBe('/dashboard/crew/shifts/sha_missing')
    }, 180_000)
  })

  describe('notifyUser (notify, with preferences and push installed in this fixture)', () => {
    const topicsOf = async (who: Session): Promise<Json[]> => (await ok(await json(who.cookie, 'GET', preferencesApi.notifications))).topics

    it('registers the shifts topics in the channel matrix, SMS only where it is offered and off by default', async () => {
      const ann = await user('Pmatrix')
      const topics = (await topicsOf(ann)).filter(topic => topic.id.startsWith('shifts.'))
      expect(topics.map(topic => [topic.id, topic.channels])).toEqual([
        ['shifts.reminder', ['email', 'sms', 'push']],
        ['shifts.swap', ['email', 'push']],
        ['shifts.broadcast', ['email', 'sms', 'push']],
        ['shifts.digest', ['email', 'push']],
      ])
      expect(topics.every(topic => topic.settings.email && topic.settings.push && !topic.settings.sms)).toBe(true)
    })

    it('sends a reminder through notifyUser: the person\'s channels decide, and a registered device gets the push', async () => {
      const setup = await newSetup()
      const [ann, bo] = await Promise.all([user('Pann'), user('Pbo')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, bo)
      await patchShift(setup.shifts[0]!.id, { startsAt: '2036-05-01T10:00:00.000Z', endsAt: '2036-05-01T14:00:00.000Z' })
      await assigned(setup.shifts[0]!.id, ann)
      await assigned(setup.shifts[0]!.id, bo)
      await registerDevice(ann.cookie, `reminder-ann-${counter}`)
      await registerDevice(bo.cookie, `reminder-bo-${counter}`)
      // Bo turned the email off for reminders.
      await setChannels(bo.cookie, 'shifts.reminder', { email: false })

      expect(await runReminders('2036-04-30T10:00:00.000Z')).toEqual({ checked: 2, sent: 2, spent: 0 })
      const hooks = (who: Session) => getHooks().then(all => all.filter(hook => hook.name === 'reminder:sent' && hook.userId === who.id))
      expect(await hooks(ann)).toMatchObject([{ offset: 1440, channels: ['email', 'push'] }])
      expect(await hooks(bo)).toMatchObject([{ offset: 1440, channels: ['push'] }])
      expect((await getEmailsTo(ann.email)).filter(mail => mail.template?.name === 'shifts-reminder')).toHaveLength(1)
      expect((await getEmailsTo(bo.email)).filter(mail => mail.template?.name === 'shifts-reminder')).toHaveLength(0)
    })

    it('sends a broadcast through notifyUser: counts per channel, SMS needs the sender and the person', async () => {
      const op = await createOperation()
      const team = await createTeam(op.id)
      const [ann, bo] = await Promise.all([user('Pbann'), user('Pbbo')])
      await addMember(team.id, ann)
      await addMember(team.id, bo)
      await setPhone(ann.id, '+4555555555')
      await setPhone(bo.id, '+4566666666')
      await optInSms(ann.cookie)
      await registerDevice(ann.cookie, `broadcast-ann-${counter}`)
      await registerDevice(bo.cookie, `broadcast-bo-${counter}`)
      await setChannels(bo.cookie, 'shifts.broadcast', { email: false })
      const send = async (channels: string[], subject: string) => ok(await json(staff.cookie, 'POST', shiftsApi.admin.broadcasts, { operationId: op.id, audience: {}, channels, subject: { en: subject }, message: { en: 'Hello' } }))

      // Email and SMS asked for: Ann gets all three; Bo has the email off, and never chose SMS, so only the push.
      expect(await send(['email', 'sms'], 'Both')).toMatchObject({ delivery: 'done', recipientCount: 2, sent: { email: 1, sms: 1, push: 2 } })
      expect(await getEmailsTo(ann.email).then(mails => mails.filter(mail => mail.subject === 'Both'))).toHaveLength(1)
      expect(await getEmailsTo(bo.email).then(mails => mails.filter(mail => mail.subject === 'Both'))).toHaveLength(0)
      expect(await getSmsTo('+4555555555')).toHaveLength(1)
      expect(await getSmsTo('+4566666666')).toHaveLength(0)

      // SMS alone reaches only the person who opted in, and sends no push.
      expect(await send(['sms'], 'Text only')).toMatchObject({ sent: { email: 0, sms: 1, push: 0 } })
      expect(await getSmsTo('+4555555555')).toHaveLength(2)
      expect(await getSmsTo('+4566666666')).toHaveLength(0)
    })
  })

  describe('on-duty live layer', () => {
    const putLayout = async (operationId: string, features: Json[]) =>
      ok(await json(staff.cookie, 'PUT', operationsApi.admin.venueLayout(operationId), { layout: { features } }))

    it('draws a point per team and shift location of the venue layout, and the leads\' names only with shifts:pii', async () => {
      const setup = await newSetup({}, { publish: false })
      const [third] = await bulk(setup.schedule.id, { teamId: setup.team.id, days: ['2027-06-28'], slots: [{ start: '23:00', end: '23:30' }] })
      await publish(setup.schedule.id)
      const [ann, lead, bo, outsider] = await Promise.all([user('Mann'), user('Mlead'), user('Mbo'), user('Mout')])
      await addMember(setup.team.id, ann)
      await addMember(setup.team.id, lead, 'lead')
      await addMember(setup.team.id, bo)
      await putLayout(setup.op.id, [
        { id: 'bar-1', kind: 'operations.station', geometry: { type: 'Point', coordinates: [10, 20] } },
        { id: 'stage', kind: 'maps.area', geometry: { type: 'Polygon', coordinates: [[[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]] } },
      ])

      const now = { startsAt: iso(-HOUR), endsAt: iso(HOUR) }
      await patchShift(setup.shifts[0]!.id, { ...now, location: { name: 'Bar 1', featureId: 'bar-1' } })
      await patchShift(setup.shifts[1]!.id, { ...now, location: { featureId: 'stage' } })
      // A feature the layout does not have is skipped.
      await patchShift(third!.id, { ...now, location: { featureId: 'gone' } })
      // The old map reference is not part of a location any more.
      expect((await json(staff.cookie, 'PATCH', shiftsApi.admin.shift(third!.id), { location: { mapId: 'map_1', featureId: 'bar-1' } })).status).toBe(400)
      await assigned(setup.shifts[0]!.id, ann)
      await assigned(setup.shifts[1]!.id, lead)
      await assigned(third!.id, bo)

      const layer = (cookie: string) => json(cookie, 'GET', shiftsApi.onDuty(setup.op.id))
      // Ann takes part (an explicit team role): the points, the team and the numbers, no names.
      const forAnn = await ok(await layer(ann.cookie))
      expect(forAnn.type).toBe('FeatureCollection')
      expect(forAnn.features).toHaveLength(2)
      const byCoordinates = (collection: Json, coordinates: number[]) => collection.features.find((feature: Json) => JSON.stringify(feature.geometry.coordinates) === JSON.stringify(coordinates))
      expect(byCoordinates(forAnn, [10, 20])).toMatchObject({ geometry: { type: 'Point' }, properties: { teamId: setup.team.id, featureId: 'bar-1', count: 1, leadsOnDuty: 0 } })
      // The area is drawn at its centroid.
      expect(byCoordinates(forAnn, [50, 50])).toMatchObject({ properties: { featureId: 'stage', count: 1, leadsOnDuty: 1 } })
      expect(forAnn.features.every((feature: Json) => feature.properties.leads === undefined)).toBe(true)
      expect(JSON.stringify(forAnn)).not.toContain(lead.name)

      // Staff hold shifts:pii (admin): the leads' names.
      const forStaff = await ok(await layer(staff.cookie))
      expect(byCoordinates(forStaff, [50, 50]).properties.leads).toEqual([lead.name])
      expect(byCoordinates(forStaff, [10, 20]).properties.leads).toEqual([])

      // Somebody who does not take part in the operation is refused, so the viewer hides the layer.
      await expectApiError(layer(outsider.cookie), 403)
      expect((await json(undefined, 'GET', shiftsApi.onDuty(setup.op.id))).status).toBe(401)
      // Nobody on shift at a location: no point.
      await patchShift(setup.shifts[0]!.id, { startsAt: iso(5 * HOUR), endsAt: iso(6 * HOUR) })
      expect((await ok(await layer(ann.cookie))).features).toHaveLength(1)
    })

    it('is empty without a venue layout, and needs shifts:read on a token', async () => {
      const setup = await newSetup()
      const ann = await user('Mtoken')
      await addMember(setup.team.id, ann)
      expect(await ok(await json(ann.cookie, 'GET', shiftsApi.onDuty(setup.op.id)))).toEqual({ type: 'FeatureCollection', features: [] })
      const operationsOnly = apiClient({ bearer: await createToken(ann.cookie, ['operations:read']) })
      await expectApiError(operationsOnly.json('GET', shiftsApi.onDuty(setup.op.id)), 403, 'insufficient_scope')
      const withShifts = apiClient({ bearer: await createToken(ann.cookie, ['shifts:read']) })
      expect(await withShifts.json<Json>('GET', shiftsApi.onDuty(setup.op.id))).toMatchObject({ type: 'FeatureCollection', features: [] })
    })
  })

  describe('admin dashboard', () => {
    it('counts the unfilled shifts of the next 7 days and the open swaps for staff only', async () => {
      const before = await ok(await json(staff.cookie, 'GET', shiftsApi.admin.summary))
      const setup = await newSetup({ maxPerShift: 2 })
      const ann = await user('Sumann')
      await addMember(setup.team.id, ann)
      // One shift tomorrow, half filled; the other stays in 2027, outside the window.
      const [soon] = setup.shifts
      await patchShift(soon!.id, { startsAt: iso(24 * HOUR), endsAt: iso(28 * HOUR) })
      await assigned(soon!.id, ann)
      const after = await ok(await json(staff.cookie, 'GET', shiftsApi.admin.summary))
      expect(after.days).toBe(7)
      expect(after.unfilled).toBe(before.unfilled + 1)
      expect(after.operations).toContainEqual({ id: setup.op.id, openSwaps: 0, pendingApproval: 0, unfilled: 1 })

      await expectApiError(json(undefined, 'GET', shiftsApi.admin.summary), 401)
      await expectApiError(json(ann.cookie, 'GET', shiftsApi.admin.summary), 403, 'forbidden')

      const attention = await ok(await json(staff.cookie, 'GET', '/api/admin/attention'))
      const unfilled = (attention.items as Json[]).find(item => item.id === 'shifts.unfilled')
      expect(unfilled).toMatchObject({ severity: 'warning', labelKey: 'shifts.admin.attention.unfilled' })
      expect(unfilled!.count).toBe(after.unfilled)
      expect((await ok(await json(ann.cookie, 'GET', '/api/admin/attention'))).items).toEqual([])
    })
  })
})
