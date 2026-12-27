import { z } from 'zod'
import {
  compatible,
  check,
  foods,
  places,
  catalogue,
  validateDish,
  travel,
  Search,
  Dish,
  Hit,
  Place,
  rid,
  did,
} from './catalog.js'
import { changed, hash, random, query, write, one, all, load } from './store.js'
const qty = z.int().min(1).max(100)
const Line = z.strictObject({ dish_id: did, quantity: qty })
const Cart = z.object({
  items: z.array(Dish.extend({ quantity: qty, subtotal: z.int() })),
  restaurant: Place.nullable(),
  total: z.int(),
  budget: z.int(),
  eta_minutes: z.int(),
  revision: z.int(),
})
const Preview = Cart.extend({
  confirmation_id: z.string(),
  expires_at: z.string(),
  address: z.string(),
  requires_second_confirmation: z.boolean(),
  message: z.string(),
})
const stages = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']
const Order = Cart.extend({
  order_id: z.string(),
  status: z.enum([...stages, 'CANCELLED']),
  created_at: z.string(),
  address: z.string(),
})
const oid = z.string().regex(/^TG-[A-F0-9]{12}$/)
const version = z.int().min(0).optional()
const tool = (description, input, output, run, readOnly = false) => ({
  description,
  input,
  output,
  run,
  readOnly,
})
const nil = z.strictObject({})
export function cart(u, lines = u.cart) {
  const items = lines.map(({ dish_id, quantity }) => {
    const d = validateDish(foods.get(dish_id), u.profile)
    check(qty.safeParse(quantity).success, 'QUANTITY', 'Use 1 to 100 of each item.')
    return { ...d, quantity, subtotal: d.price * quantity }
  })
  check(
    new Set(items.map((d) => d.restaurant_id)).size <= 1,
    'MIXED',
    'Use one restaurant per order. Clear the cart or swap the item first.',
  )
  const r = items.length ? places.get(items[0].restaurant_id) : null
  const total = items.reduce((a, d) => a + d.subtotal, 0)
  check(
    total <= u.profile.budget,
    'BUDGET',
    '₹' +
      total +
      ' would exceed your ₹' +
      u.profile.budget +
      ' budget. Choose fewer items or edit Preferences.' +
      (total > 2000 ? ' Orders above ₹2,000 also need two confirmations.' : ''),
  )
  return {
    items,
    restaurant: r ? { ...r, ...travel(r, u.profile) } : null,
    total,
    budget: u.profile.budget,
    eta_minutes: Math.max(0, ...items.map((d) => d.eta_minutes)),
    revision: u.rev,
  }
}
function verify(u, args) {
  if (args.revision !== undefined) changed(Number(args.revision === u.rev))
}
export async function saveCart(db, u, lines, cap, groupHash) {
  const c = cart(u, lines)
  // Host constraints also apply to changes made by a friend or the cart controls.
  const f = u.dialog.filters
  if (f && u.dialog.revision === u.rev && c.items.length) {
    check(
      c.total <= (f.max_total ?? Infinity),
      'BUDGET',
      'This change exceeds the limit in chat. Clear the cart to start again.',
    )
    check(
      c.items.every(
        (d) =>
          (!f.diet || compatible(d, f.diet)) &&
          d.eta_minutes <= (f.max_eta_minutes ?? Infinity) &&
          !d.allergens.some((a) => f.exclude_allergens?.includes(a)),
      ),
      'CONSTRAINT',
      'This change conflicts with the request in chat.',
    )
  }
  check(
    c.total <= (cap ?? Infinity),
    'BUDGET',
    'That would exceed the requested total. Your cart is unchanged.',
  )
  const sql =
    'UPDATE accounts SET cart=?,rev=rev+1,ticket=NULL,phase=0,expires=NULL WHERE id=? AND rev=?'
  changed(
    await write(
      db,
      sql + (groupHash ? ' AND share=? AND share_until>?' : ''),
      JSON.stringify(lines),
      u.id,
      u.rev,
      ...(groupHash ? [groupHash, Date.now()] : []),
    ),
  )
  return { ...c, revision: u.rev + 1 }
}
async function replace(db, u, a) {
  verify(u, a)
  check(
    new Set(a.items.map((x) => x.dish_id)).size === a.items.length,
    'DUPLICATE',
    'Combine quantities for identical dishes.',
  )
  return saveCart(db, u, a.items, a.max_total)
}
export async function add(db, u, a, groupHash) {
  verify(u, a)
  const d = validateDish(foods.get(a.dish_id), u.profile)
  check(
    !a.restaurant_id || a.restaurant_id === d.restaurant_id,
    'RESTAURANT',
    'Restaurant and dish do not match.',
  )
  const lines = u.cart.map((l) => ({ ...l }))
  const found = lines.find((i) => i.dish_id === a.dish_id)
  if (found) found.quantity += a.quantity ?? 1
  else lines.push({ dish_id: a.dish_id, quantity: a.quantity ?? 1 })
  return saveCart(db, u, lines, a.max_total, groupHash)
}
export const TTL = 180000
async function preview(db, u, a, second = false) {
  verify(u, a)
  const c = cart(u)
  check(c.items.length, 'EMPTY', 'Your cart is empty.')
  check(c.total <= (a.max_total ?? Infinity), 'BUDGET', 'Preview exceeds the requested budget.')
  const token = random(),
    expires = Date.now() + TTL
  const condition = second ? ' AND ticket=? AND phase=1 AND expires>?' : ''
  changed(
    await write(
      db,
      'UPDATE accounts SET ticket=?,expires=?,phase=? WHERE id=? AND rev=?' + condition,
      await hash(token),
      expires,
      second ? 2 : 1,
      u.id,
      u.rev,
      ...(second ? [u.ticket, Date.now()] : []),
    ),
  )
  return {
    ...c,
    confirmation_id: token,
    address: u.profile.address,
    expires_at: new Date(expires).toISOString(),
    requires_second_confirmation: c.total > 2000 && !second,
    message: second
      ? 'Over ₹2,000. Order not placed. Ask again and use this new ID only after a second explicit yes.'
      : 'Show the exact cart, total, ETA and address. Wait for an explicit yes.',
  }
}
export function statusAt(row, ms, now = Date.now()) {
  return row.cancelled
    ? 'CANCELLED'
    : stages[Math.min(4, Math.max(0, Math.floor((now - row.created) / ms)))]
}
function format(row, ms) {
  return {
    ...JSON.parse(row.snapshot),
    order_id: row.id,
    status: statusAt(row, ms),
    created_at: new Date(row.created).toISOString(),
  }
}
export async function history(db, uid, ms) {
  return (await all(db, 'SELECT * FROM orders WHERE uid=? ORDER BY created DESC LIMIT 30', uid)).map(
    (o) => format(o, ms),
  )
}
async function place(db, u, a, ms) {
  const digest = await hash(a.confirmation_id)
  check(
    u.ticket && digest === u.ticket && u.expires > Date.now() && [1, 2].includes(u.phase),
    'CONFIRMATION',
    'Missing, expired or stale confirmation. Preview again and ask for yes.',
  )
  const c = cart(u)
  check(c.items.length, 'EMPTY', 'Nothing to place.')
  if (c.total > 2000 && u.phase === 1)
    return { placed: false, second_confirmation_required: true, ...(await preview(db, u, {}, true)) }
  const id = 'TG-' + random().slice(0, 12).toUpperCase()
  const snap = JSON.stringify({ ...c, address: u.profile.address })
  const now = Date.now()
  // One atomic batch. Concurrent requests cannot both satisfy the same ticket predicate.
  const result = await db.batch([
    query(
      db,
      'INSERT INTO orders(id,uid,created,snapshot) SELECT ?,id,?,? FROM accounts WHERE id=? AND rev=? AND ticket=? AND expires>? AND phase=?',
      id,
      now,
      snap,
      u.id,
      u.rev,
      digest,
      now,
      u.phase,
    ),
    query(
      db,
      "UPDATE accounts SET cart='[]',rev=rev+1,ticket=NULL,phase=0,expires=NULL,share=NULL,share_until=NULL,dialog='{}' WHERE id=? AND ticket=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND uid=?)",
      u.id,
      digest,
      id,
      u.id,
    ),
  ])
  changed(result[0].meta.changes)
  return {
    placed: true,
    second_confirmation_required: false,
    ...format({ id, created: now, snapshot: snap }, ms),
  }
}
async function track(db, u, a, ms) {
  const row = await one(db, 'SELECT * FROM orders WHERE uid=? AND id=?', u.id, a.order_id)
  check(row, 'NOT_FOUND', 'No matching order.', 404)
  return format(row, ms)
}
async function cancel(db, u, a, ms) {
  const o = await track(db, u, a, ms)
  if (o.status === 'CANCELLED') return o
  check(
    await write(
      db,
      'UPDATE orders SET cancelled=1 WHERE uid=? AND id=? AND cancelled=0 AND created>?',
      u.id,
      a.order_id,
      Date.now() - 2 * ms,
    ),
    'TOO_LATE',
    'Preparation has started. Cancellation is closed.',
  )
  return track(db, u, a, ms)
}
const cap = z.int().min(0).optional().describe('Optional stricter cap on the entire cart, in rupees.')
export const tools = {
  search_restaurants: tool(
    'Find open kitchens in your city. All matching dishes satisfy profile, quantity, budget and filters. ETA in minutes. Use matching_dishes for exact prices and times.',
    Search,
    z.object({ restaurants: z.array(Hit), city: z.string(), budget: z.int() }),
    (_, u, f) => catalogue(u.profile, f),
    true,
  ),
  get_menu: tool(
    'Get compatible, affordable dishes with tags and ETA for a restaurant. Check is_open.',
    Search.extend({ restaurant_id: rid }),
    z.object({ restaurant: Place, dishes: z.array(Dish) }),
    (_, u, a) => catalogue(u.profile, a, true),
    true,
  ),
  add_to_cart: tool(
    'Add a quantity of one dish. One kitchen per cart. Safety and budget are hard limits. Invalidates confirmations.',
    z.strictObject({
      dish_id: did,
      quantity: qty.optional(),
      restaurant_id: rid.optional(),
      revision: version,
      max_total: cap,
    }),
    Cart,
    (db, u, a) => add(db, u, a),
  ),
  view_cart: tool(
    'Read the current cart total, items, revision and ETA.',
    nil,
    Cart,
    (_, u) => cart(u),
    true,
  ),
  update_cart: tool(
    'Atomically replace the whole cart, e.g. for swaps or quantity changes. An empty items array clears it. Use the latest revision.',
    z.strictObject({ items: z.array(Line).max(25), revision: z.int().min(0), max_total: cap }),
    Cart,
    replace,
  ),
  preview_order: tool(
    'Issue a single-use 3-minute confirmation ID. Show preview to the user and wait for yes. Replaces any earlier preview.',
    z.strictObject({ revision: version, max_total: cap }),
    Preview,
    (db, u, a) => preview(db, u, a),
  ),
  place_order: tool(
    'Use ONLY after an explicit yes to this preview. If placed=false ask AGAIN and use the fresh confirmation_id only after a second yes. Never retry automatically.',
    z.strictObject({ confirmation_id: z.string().min(1).max(128) }),
    Cart.extend({
      placed: z.boolean(),
      second_confirmation_required: z.boolean(),
      order_id: oid.optional(),
      status: Order.shape.status.optional(),
      created_at: z.string().optional(),
      confirmation_id: z.string().optional(),
      expires_at: z.string().optional(),
      requires_second_confirmation: z.boolean().optional(),
      address: z.string(),
      message: z.string().optional(),
    }),
    place,
  ),
  track_order: tool('Track your order by ID.', z.strictObject({ order_id: oid }), Order, track, true),
  cancel_order: tool(
    'Cancel your order before preparation begins, only on explicit request.',
    z.strictObject({ order_id: oid }),
    Order,
    cancel,
  ),
  order_history: tool(
    'Recent orders for tracking or a usual selection. Revalidate before reordering.',
    nil,
    z.object({ orders: z.array(Order) }),
    async (db, u, _, ms) => ({ orders: await history(db, u.id, ms) }),
    true,
  ),
}
export async function execute(env, uid, name, input) {
  check(Object.hasOwn(tools, name), 'UNKNOWN_TOOL', 'Unknown tool.', 404)
  const def = tools[name],
    a = def.input.parse(input)
  const out = await def.run(env.DB, await load(env.DB, uid), a, env.STEP_MS || 20000)
  return def.output.parse(out)
}
