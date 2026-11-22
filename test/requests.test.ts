/**
 * Generated requests to every route, from a signed-out visitor, Ada and
 * Grace: any method, each path with each record it may name, the path spelled
 * other ways, and bodies, queries and headers a browser or an attacker sends.
 * Whatever arrives, each answer keeps the framework's rules (no 500, another
 * site's write refused, a signed-in page never kept by a shared cache, ...),
 * no one sees another member's companies, contacts, deals or timeline, no one
 * but its owner changes one, no record names another member's, only a
 * visitor starting the demo makes an account, and a refused request writes
 * nothing.
 *
 * `bun test` sends 200 requests from a fixed seed, which reach each of the
 * app's 33 routes only now and then: an unscoped delete in one action took
 * 355. `bun run fuzz` sends 5,000 from a new seed. So every page is also
 * opened by each member, with each record its path names, every time.
 *
 * The forms come from the routes: an action that takes `form(Schema)` is
 * sent fields that pass it, so a new one is fuzzed once it is registered.
 * `forms` adds the fields that name a record, a contact's company and a
 * deal's company and contact, which a generated id never matches. A new
 * placeholder in src/paths.ts is a type error at `params` until it is given
 * values here.
 */
import { expect, test } from 'bun:test'
import type { D1Database } from '@cloudflare/workers-types'
import { Redacted } from 'effect'
import {
  brokenPromises,
  fuzz,
  fuzzRequest,
  fuzzTimeout,
  leaks,
  ownership,
  refusedWrites,
  sendFuzzRequest,
  strangerWrites,
  type FuzzRequest,
  type Refusal,
  type RowsChange,
} from '@popcomputer/web/fuzz'
import { signedIn, testEnv } from '@popcomputer/web/testing'
import { routes } from '../src/app'
import { createDb } from '../src/db'
import { paths } from '../src/paths'
import { activities, companies, contacts, deals, rateLimit, user, verification } from '../src/schema'
import { app, freshEnv } from './app'
import { databases } from './databases'

/** A UUID, as a form's companyId or contactId must be, ending in `tail`: ada's in ada, grace's in 9ace. */
const uuid = (tail: string) => `00000000-0000-4000-8000-${tail.padStart(12, '0')}`

const records = {
  ada: { company: uuid('ada1'), contact: uuid('ada2'), deal: uuid('ada3'), task: uuid('ada4'), note: uuid('ada5') },
  grace: { company: uuid('9ace1'), contact: uuid('9ace2'), deal: uuid('9ace3'), task: uuid('9ace4'), note: uuid('9ace5') },
}

/** A record no one has. */
const missing = uuid('0')

// Text only each member's own records hold: an answer that shows it to
// anyone else leaked it. Their session's token is shown to no one.
const canaries = {
  ada: { company: 'canary-ada-7f3a', contact: 'canary-ada-0c51', deal: 'canary-ada-91c2', task: 'canary-ada-5e8d', note: 'canary-ada-b04e', token: 'token-ada-2d6f' },
  grace: { company: 'canary-grace-38e1', contact: 'canary-grace-a9d4', deal: 'canary-grace-16bc', task: 'canary-grace-e72a', note: 'canary-grace-4f90', token: 'token-grace-c35b' },
}

const since = new Date(Date.UTC(2026, 0, 1))
const until = new Date(Date.UTC(2100, 0, 1))

const member = (id: 'ada' | 'grace', name: string) => ({
  user: { id, name, email: `${id}@example.com`, emailVerified: true, image: null, createdAt: since, updatedAt: since, isAnonymous: false },
  session: {
    id: `s-${id}`,
    userId: id,
    // The request sees the session's token Redacted, as Better Auth's session gives it.
    token: Redacted.make(canaries[id].token),
    expiresAt: until,
    createdAt: since,
    updatedAt: since,
    ipAddress: null,
    userAgent: null,
  },
})

const people = { ada: member('ada', 'Ada'), grace: member('grace', 'Grace') }

type Person = keyof typeof people

/** Each member's own CRM: a company, a contact there, a deal with both, a task on the deal and a note on the contact. */
const crmOf = (person: Person) => {
  const own = records[person]
  const text = canaries[person]

  return {
    company: { id: own.company, userId: person, name: text.company, notes: text.company },
    contact: { id: own.contact, userId: person, companyId: own.company, name: text.contact, email: `${text.contact}@example.com` },
    deal: { id: own.deal, userId: person, companyId: own.company, contactId: own.contact, title: text.deal, value: 1000, notes: text.deal },
    activities: [
      { id: own.task, userId: person, dealId: own.deal, kind: 'task' as const, body: text.task, dueOn: '2030-01-01' },
      { id: own.note, userId: person, contactId: own.contact, kind: 'note' as const, body: text.note },
    ],
  }
}

// Each member's records, and a missing one.
const params = {
  deal: [records.ada.deal, records.grace.deal, missing],
  contact: [records.ada.contact, records.grace.contact, missing],
  company: [records.ada.company, records.grace.company, missing],
  activity: [records.ada.task, records.ada.note, records.grace.task, missing],
} as const

const requests = fuzzRequest({
  paths,
  routes,
  params,
  people: ['ada', 'grace'],
  // The fields that name a record by id, each with their own, another member's or a missing one.
  forms: [
    { method: 'POST', path: paths.contacts, fields: ['name=Alan Turing', 'companyId={company}'] },
    { method: 'PUT', path: paths.contact, fields: ['name=Alan Turing', 'companyId={company}'] },
    { method: 'POST', path: paths.pipeline, fields: ['title=Rollout', 'value=1000', 'stage=lead', 'companyId={company}', 'contactId={contact}'] },
    { method: 'PUT', path: paths.deal, fields: ['title=Rollout', 'value=1000', 'stage=won', 'companyId={company}', 'contactId={contact}'] },
  ],
  // The searches, filters and prefills the lists and new-record pages read.
  query: ['q=canary', 'show=done', 'stage=won', `companyId=${records.grace.company}`, `contactId=${records.grace.contact}`],
})

/** What a request did to a table's rows: rows added, changed and removed, by id. */
function writes(change: RowsChange<{ readonly id: string }>) {
  const was = new Map(change.before.map((row) => [row.id, JSON.stringify(row)]))
  const now = new Map(change.after.map((row) => [row.id, JSON.stringify(row)]))

  return {
    created: [...now.keys()].filter((id) => !was.has(id)),
    changed: [...now].filter(([id, row]) => was.has(id) && was.get(id) !== row).map(([id]) => id),
    deleted: [...was.keys()].filter((id) => !now.has(id)),
  }
}

type Rows = {
  readonly companies: ReadonlyArray<typeof companies.$inferSelect>
  readonly contacts: ReadonlyArray<typeof contacts.$inferSelect>
  readonly deals: ReadonlyArray<typeof deals.$inferSelect>
  readonly activities: ReadonlyArray<typeof activities.$inferSelect>
}

/**
 * Each record that names another owner's: a contact's company, a deal's
 * company or contact, an activity's deal, contact or company. The triggers
 * in migrations/0001_owner_rules.sql refuse the first two, and an activity
 * takes its subject from the record its route binds.
 */
function crossOwnerLinks(rows: Rows): string[] {
  const owners = new Map([...rows.companies, ...rows.contacts, ...rows.deals].map((row) => [row.id, row.userId]))
  const links = [
    ...rows.contacts.map((row) => ({ row, names: [row.companyId] })),
    ...rows.deals.map((row) => ({ row, names: [row.companyId, row.contactId] })),
    ...rows.activities.map((row) => ({ row, names: [row.dealId, row.contactId, row.companyId] })),
  ]

  return links.flatMap(({ row, names }) =>
    names
      .filter((name) => name !== null && owners.has(name) && owners.get(name) !== row.userId)
      .map((name) => `${row.userId}'s ${row.id} names ${owners.get(name ?? '')}'s ${name}`)
  )
}

// One database for every case of the property, emptied as each starts: a new
// one takes several times what a request does. Each case still gets bindings
// of its own from freshEnv(), and with them its own sign-in limiter.
let shared: D1Database | undefined

/**
 * A D1 database holding each member's CRM and nothing else, as the Worker's
 * bindings reach it: one of its own, or `database`, emptied first.
 */
async function seeded(database?: D1Database) {
  const bindings = await freshEnv(database)

  if (bindings.DB === undefined) throw new Error('freshEnv gives DB a database.')

  const db = createDb(bindings.DB)
  const crm = { ada: crmOf('ada'), grace: crmOf('grace') }
  const seeds = [
    db.insert(user).values([people.ada.user, people.grace.user]),
    db.insert(companies).values([crm.ada.company, crm.grace.company]),
    db.insert(contacts).values([crm.ada.contact, crm.grace.contact]),
    db.insert(deals).values([crm.ada.deal, crm.grace.deal]),
    db.insert(activities).values([...crm.ada.activities, ...crm.grace.activities]),
  ] as const

  if (database === undefined) {
    await db.batch(seeds)
  } else {
    // Every table a case's seeding or its request can write is emptied as
    // the case starts, not as it ends, so a case that throws leaves the next
    // nothing, and in one batch with the seeding. Deleting every user deletes
    // all that is theirs too, their sessions, accounts, companies, contacts,
    // deals and activities, by each table's ON DELETE CASCADE; the other two
    // tables have no owner. Three deletes rather than nine, since Miniflare
    // prepares each statement in a call of its own, and those calls take
    // longer than the batch does.
    await db.batch([db.delete(verification), db.delete(rateLimit), db.delete(user), ...seeds])
  }

  return { bindings, db }
}

/**
 * Sends `sent` to the seeded database, and checks its answer and what it did
 * to the rows: each rule it broke, with the answer and the rows' change.
 * Nothing when fetch refuses to make the request: it never reaches the Worker.
 */
async function exchange(sent: FuzzRequest<Person>, { bindings, db }: Awaited<ReturnType<typeof seeded>>) {
  const rows = async () => {
    const [users, companyRows, contactRows, dealRows, activityRows] = await db.batch([
      db.select({ id: user.id, name: user.name, email: user.email, isAnonymous: user.isAnonymous }).from(user).orderBy(user.id),
      db.select().from(companies).orderBy(companies.id),
      db.select().from(contacts).orderBy(contacts.id),
      db.select().from(deals).orderBy(deals.id),
      db.select().from(activities).orderBy(activities.id),
    ])

    return { users, companies: companyRows, contacts: contactRows, deals: dealRows, activities: activityRows }
  }

  const before = await rows()
  const env = sent.person === null ? bindings : testEnv(signedIn(people[sent.person]), bindings)
  const answer = await sendFuzzRequest(app, sent, env)

  if (answer === undefined) return undefined

  const after = await rows()
  const change = {
    users: { before: before.users, after: after.users },
    companies: { before: before.companies, after: after.companies },
    contacts: { before: before.contacts, after: after.contacts },
    deals: { before: before.deals, after: after.deals },
    activities: { before: before.activities, after: after.activities },
  }

  // A visitor who starts the demo becomes a guest, whose sample CRM is their
  // own: they send the rest of the request as that guest.
  const accounts = writes(change.users).created
  const guest = sent.person === null && accounts.length === 1 ? accounts[0] : undefined
  const sender: FuzzRequest = guest === undefined ? sent : { ...sent, person: guest }
  const madeAccounts =
    accounts.length > (sent.person === null ? 1 : 0) || after.users.some((row) => accounts.includes(row.id) && !row.isAnonymous)
      ? [`${sent.person ?? 'a visitor'} made the accounts ${accounts.join(', ')}`]
      : []

  const broken = [
    ...brokenPromises(sent, answer),
    ...leaks(sent, answer, { ada: Object.values(canaries.ada), grace: Object.values(canaries.grace) }),
    ...strangerWrites(sender, change.users, { id: (row) => row.id, owner: (row) => row.id }),
    ...strangerWrites(sender, change.companies, ownership(routes, 'companies')),
    ...strangerWrites(sender, change.contacts, ownership(routes, 'contacts')),
    ...strangerWrites(sender, change.deals, ownership(routes, 'deals')),
    ...strangerWrites(sender, change.activities, ownership(routes, 'activities')),
    ...crossOwnerLinks(after),
    ...madeAccounts,
    ...refusedWrites(answer, change.users),
    ...refusedWrites(answer, change.companies),
    ...refusedWrites(answer, change.contacts),
    ...refusedWrites(answer, change.deals),
    ...refusedWrites(answer, change.activities),
  ]

  return { answer, change, broken }
}

const refusal = (sent: FuzzRequest, broken: ReadonlyArray<string>): Refusal =>
  broken.length === 0 ? undefined : `${sent.method} ${sent.path}: ${broken.join('; ')}`

/**
 * How many cases were answered, rendered a page, and, from a member's
 * request, created, changed or deleted a company, contact, deal or activity.
 * An app that refuses everything keeps every rule, so each must happen: a
 * failed form's 303 back reaches nothing.
 */
const reached = { cases: 0, rendered: 0, created: 0, changed: 0, deleted: 0 }

test('any request keeps the rules, and the CRM’s forms reach their actions', async () => {
  await fuzz(requests, async (sent) => {
    shared ??= await databases.fresh()

    const result = await exchange(sent, await seeded(shared))

    if (result === undefined) return undefined

    const { answer, change, broken } = result
    const made = [change.companies, change.contacts, change.deals, change.activities].map(writes)

    reached.cases += 1
    if (answer.response.status === 200) reached.rendered += 1
    if (sent.person !== null && made.some((each) => each.created.length > 0)) reached.created += 1
    if (sent.person !== null && made.some((each) => each.changed.length > 0)) reached.changed += 1
    if (sent.person !== null && made.some((each) => each.deleted.length > 0)) reached.deleted += 1

    return refusal(sent, broken)
  }, { runs: 200 })

  // A replay runs one case; a full run must have done each.
  if (reached.cases < 100) return

  expect(Object.entries(reached).filter(([, count]) => count === 0).map(([what]) => what)).toEqual([])
}, fuzzTimeout)

/** A path with each value its placeholders take, as the GET routes declare it. */
const filled = (path: string): ReadonlyArray<string> => {
  const values: Readonly<Record<string, ReadonlyArray<string>>> = params
  const name = /\{(\w+)\}/.exec(path)?.[1]

  return name === undefined ? [path] : (values[name] ?? []).flatMap((value) => filled(path.replace(`{${name}}`, value)))
}

test('every page keeps the rules, opened by each member with each record its path names', async () => {
  const database = await seeded()
  const pages = routes.getRegistry().all().filter((route) => route.method === 'get').flatMap((route) => filled(route.path))
  const refusals: Array<Refusal> = []

  for (const person of ['ada', 'grace'] as const) {
    for (const path of pages) {
      const sent: FuzzRequest<Person> = { person, method: 'GET', path, query: '', headers: { 'x-inertia': 'true' }, body: { as: 'none' } }
      const result = await exchange(sent, database)

      refusals.push(result === undefined ? `GET ${path} was never sent` : refusal(sent, result.broken))
    }
  }

  expect(pages.length).toBeGreaterThan(20)
  expect(refusals.filter((each) => each !== undefined)).toEqual([])
}, fuzzTimeout)
