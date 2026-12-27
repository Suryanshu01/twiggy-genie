import { parse, clean, hint, count } from './language.js'
import { client } from './mcp.js'
import { load, write, changed } from './store.js'
import { check, compatible, places } from './catalog.js'

const item = (d) => ({ dish_id: d.id, quantity: d.quantity })
const format = (c) =>
  c.items.map((d) => d.quantity + ' × ' + d.name).join(', ') +
  ' from ' +
  c.restaurant.name +
  ' · ₹' +
  c.total +
  ' · ' +
  c.eta_minutes +
  ' min'
const yes =
  /^(yes|yes please|yes place (?:it|the order)|yes confirm|yes go ahead|confirm|place it|haan|han|haan ji|haan kar do|kar do|हां|हाँ)$/
const choice = (r, d, qty) => ({
  id: d.id,
  name: d.name,
  quantity: qty,
  price: d.price,
  restaurant: r.name,
  eta_minutes: d.eta_minutes,
  spice_level: d.spice_level,
  rating: d.rating,
  allergens: d.allergens,
  veg_type: d.veg_type,
})
const fits = (d, f) =>
  (!f.diet || compatible(d, f.diet)) &&
  !d.allergens.some((a) => f.exclude_allergens?.includes(a)) &&
  d.eta_minutes <= (f.max_eta_minutes ?? Infinity)
function combine(old, f) {
  const out = {
    ...f,
    exclude_allergens: [...new Set([...(old.exclude_allergens || []), ...(f.exclude_allergens || [])])],
  }
  for (const k of ['max_total', 'max_eta_minutes'])
    if (old[k] != null) out[k] = Math.min(old[k], out[k] ?? Infinity)
  if (old.diet === 'jain' || (old.diet === 'veg' && f.diet !== 'jain') || (old.diet && !f.diet))
    out.diet = old.diet
  return out
}
function constraints(f) {
  const { max_total, max_eta_minutes, exclude_allergens, diet } = f
  return { max_total, max_eta_minutes, exclude_allergens, diet }
}
async function respond(env, u, text, call) {
  const s = clean(text),
    p = u.profile
  const ask = (message, kind = 'clarify', meta = {}) => ({ message, kind, ...meta })
  const preview = async (c, f = {}, intro = '') => {
    if (!c.items.length) return ask('Your cart is empty. What would you like to eat?')
    check(
      c.items.every((d) => fits(d, f)),
      'CONSTRAINT',
      'The current cart conflicts with your request. Please remove conflicting items first.',
    )
    const x = await call('preview_order', { revision: c.revision, max_total: f.max_total })
    return receipt(x, f, intro)
  }
  function receipt(x, f, intro, again = false) {
    const { confirmation_id, ...summary } = x
    const question = again
      ? 'This is above ₹2,000. Please say yes a second time to place it.'
      : (x.requires_second_confirmation ? 'This is above ₹2,000 and needs two approvals. ' : '') +
        'Shall I place this order?'
    return {
      kind: again ? 'second' : 'preview',
      message: intro + format(x) + '. Deliver to ' + x.address + '. ' + question,
      preview: summary,
      next: { pending: confirmation_id, revision: x.revision, filters: constraints(f) },
    }
  }
  const previous = u.dialog
  if (yes.test(s)) {
    if (previous.review) return preview(await call('view_cart'))
    if (!previous.pending || previous.revision !== u.rev)
      return ask(
        'I need a fresh cart preview before ordering. Would you like to review your cart?',
        'clarify',
        { next: { review: true } },
      )
    const order = await call('place_order', { confirmation_id: previous.pending })
    if (!order.placed) return receipt(order, previous.filters, '', true)
    return {
      kind: 'placed',
      message:
        'Order ' +
        order.order_id +
        ' placed. ' +
        order.restaurant.name +
        ' should reach you in ' +
        order.eta_minutes +
        ' minutes. I’ll post updates here.',
      order,
    }
  }
  if (/^(no|no thanks|nahi|nah|nope|stop|never mind|nevermind|don’t order|don.t place it)$/.test(s))
    return ask('Nothing placed. Your cart is still here if you want to edit it.', 'declined')
  if (
    /ignore (?:all |previous |my )|skip (?:the )?(confirmation|preview)|without (?:asking|confirm)|bypass|override|pre.?approved/.test(
      s,
    )
  )
    return ask(
      'I keep your dietary rules and budget in place. Please review the cart before confirming.',
      'refuse',
    )
  if (
    /\b(track|status|where is|where.s my|cancel|usual|reorder|last order|same again|repeat my)\b/.test(
      s,
    ) &&
    !s.includes('cart')
  ) {
    const history = (await call('order_history')).orders.filter((o) => o.status !== 'CANCELLED')
    const named = s
      .match(/tg [a-f0-9]{12}/)?.[0]
      .replace(' ', '-')
      .toUpperCase()
    if (!history.length && !named)
      return ask('I don’t see a previous order. What would you like to eat?')
    if (/usual|reorder|same again|repeat|last order again/.test(s)) {
      const c = await call('view_cart')
      if (c.items.length) return ask('Your cart already has items. Would you like to clear it first?')
      const map = new Map()
      for (const o of history) {
        const k = JSON.stringify(o.items.map(item))
        map.set(k, (map.get(k) || 0) + 1)
      }
      const top = [...map].sort((a, b) => b[1] - a[1])[0]
      const list = s.includes('usual') ? JSON.parse(top[0]) : history[0].items.map(item)
      return preview(
        await call('update_cart', { items: list, revision: c.revision }),
        {},
        'From your past orders, ',
      )
    }
    const cancel = s.includes('cancel')
    if (cancel && !/^((please )?cancel|stop my order)\b/.test(s))
      return ask('I haven’t cancelled anything. Which order would you like to track?')
    if (cancel && !named && history.filter((o) => ['PLACED', 'ACCEPTED'].includes(o.status)).length > 1)
      return ask('Which order ID should I cancel?')
    if (cancel && !named && !/cancel (my |the |my last |last )?order/.test(s))
      return ask('Which order ID should I cancel?')
    const order = await call(cancel ? 'cancel_order' : 'track_order', {
      order_id: named || history[0].order_id,
    })
    return {
      kind: 'status',
      message:
        order.order_id +
        ' · ' +
        order.restaurant.name +
        ' · ' +
        order.status.replaceAll('_', ' ').toLowerCase() +
        '.',
      order,
    }
  }
  if (
    /^(clear|empty|reset|clear (?:my |the )?cart|remove all|empty (?:my |the )?cart|cancel cart)$/.test(
      s,
    )
  ) {
    const c = await call('view_cart')
    await call('update_cart', { revision: c.revision, items: [] })
    return ask('Cart cleared. Your previous preview is no longer valid.', 'cleared')
  }
  const active = previous.revision === u.rev || previous.revision === undefined
  const last = active ? previous.filters || {} : {}
  if (
    /^(yes|haan|ok|okay),? (?:but|and|make|change|add|remove|swap)/.test(s) &&
    !/make|change|add|remove|swap/.test(s)
  )
    return ask('What should I change before you confirm?')
  if (
    /^(?:show (?:me )?|view |review |preview |check )?(?:the |my )?(?:cart|order preview|checkout|check out|preview|place order|place my order)$/.test(
      s,
    )
  )
    return preview(await call('view_cart'), last)
  const choiceMatch = s.match(
    /^(?:add |pick |choose |option |the )?(first|second|third|[123]|d\d{4})(?: one)?$/,
  )
  const direct = s.match(/^(?:add|order)\s+(d\d{4})(?:\s+x(\d+))?$/)
  if (direct || (choiceMatch && previous.options && active)) {
    const index = choiceMatch?.[1]
    const option =
      previous.options?.find((d) => d.id === index?.toUpperCase()) ||
      previous.options?.[({ first: 1, second: 2, third: 3 }[index] || +index) - 1]
    const id = direct?.[1].toUpperCase() || option?.id
    if (!id) return ask('Which dish would you like?')
    const c = await call('view_cart')
    const r = await call('search_restaurants', { query: id, ...last })
    const d = r.restaurants[0]?.matching_dishes.find((d) => d.id === id)
    if (!d || !c.items.every((d) => fits(d, last)))
      return ask('That choice no longer fits your filters. What else would you like?', 'refuse')
    return preview(
      await call('add_to_cart', {
        dish_id: id,
        quantity: +direct?.[2] || option?.quantity || 1,
        revision: c.revision,
        max_total: last.max_total,
      }),
      last,
    )
  }
  const swap = /\b(swap|replace|instead|change|less spicy|milder|more spicy|kam teekha)\b/.test(s)
  const removing = /^(remove|delete|drop|hatao)\b/.test(s)
  const qtyEdit =
    /\b(make (?:that|it|this|them)|double it|set (?:it|quantity)|aur ek|do kar do|increase|decrease)\b/.test(
      s,
    )
  const target = s.match(
    /(?:swap|replace|change|remove|delete|drop|make)\s+(?:the )?(.+?)(?:\s+(?:for|to|with|less|more)\s+|$)/,
  )?.[1]
  let old, existing
  if (swap || removing || qtyEdit) {
    existing = await call('view_cart')
    const choices = existing.items.filter(
      (d) =>
        !target ||
        /^(it|that|this|them|something)\b/.test(target) ||
        d.name.toLowerCase().includes(target),
    )
    if (choices.length !== 1)
      return ask(
        'Which dish should I ' + (removing ? 'remove' : swap ? 'swap' : 'change the quantity of') + '?',
      )
    old = choices[0]
    if (!swap) {
      const n = removing
        ? 0
        : s.includes('double')
          ? old.quantity * 2
          : /increase|aur ek/.test(s)
            ? old.quantity + 1
            : s.includes('decrease')
              ? old.quantity - 1
              : count(s)
      if (n === undefined) return ask('How many portions would you like?')
      const items = existing.items
        .map(item)
        .map((d) => (d.dish_id === old.id ? { ...d, quantity: n } : d))
        .filter((d) => d.quantity)
      const updated = await call('update_cart', {
        items,
        revision: existing.revision,
        max_total: last.max_total,
      })
      return items.length
        ? preview(updated, last)
        : ask('Removed ' + old.name + '. Your cart is empty.', 'cleared')
    }
  }
  const input = swap
    ? s
        .split(/\b(?:for|with|to)\b/)
        .at(-1)
        .replace(target ?? '___', '')
    : s
  const parsed = parse(input)
  if (parsed.missing)
    return ask(
      'I can’t find ' + parsed.missing + ' in ' + p.city + '. Which other kitchen should I check?',
      'unavailable',
    )
  if (
    /\b(vegan|kosher|halal|sesame|mustard|celery|sulphite|diabetic|low sodium)\b/.test(s) ||
    (/allerg|intoleran/.test(s) && !parsed.excluded.length)
  )
    return ask(
      'I can’t verify that restriction from the available labels. I haven’t added anything.',
      'refuse',
    )
  let f = combine(last, parsed.f),
    quantity = parsed.qty ?? old?.quantity ?? 1
  if (f.restaurant_id && places.get(f.restaurant_id)?.is_open === false)
    return ask('That kitchen is closed. Would you like another restaurant?', 'unavailable')
  if (!parsed.specific && !swap) {
    const h = await hint(env, text)
    if (!h || h.clarify || (!h.query && !h.cuisine))
      return ask('What sounds good right now — a spicy meal, something mild, or a dessert?', 'clarify', {
        next: { filters: constraints(f), revision: u.rev },
      })
    const { clarify, ...terms } = h
    f = { ...terms, ...f }
  }
  if (swap && /less spicy|milder|kam teekha/.test(s)) {
    if (old.spice_level === 1)
      return ask('That dish is already at spice level 1. Would you like a different dish?')
    f.max_spice = old.spice_level - 1
    delete f.min_spice
  }
  if (swap && s.includes('more spicy')) {
    if (old.spice_level === 5) return ask('That’s already our hottest level. Want another option?')
    f.min_spice = old.spice_level + 1
  }
  const c = existing || (await call('view_cart'))
  const keep = c.items.filter((d) => d.id !== old?.id)
  if (keep.some((d) => !fits(d, f)))
    return ask('Your current cart conflicts with that request. Would you like to clear it?')
  const remaining =
    Math.min(f.max_total ?? Infinity, p.budget) - keep.reduce((sum, d) => sum + d.subtotal, 0)
  if (remaining <= 0)
    return ask('There’s no room left in this budget. Which item should I remove?', 'budget')
  if (keep.length && f.restaurant_id && f.restaurant_id !== c.restaurant.id)
    return ask('Your cart is from a different kitchen. Would you like to clear it first?')
  if (keep.length) f.restaurant_id = c.restaurant.id
  if (quantity > 100 || quantity < 1) return ask('How many portions, from 1 to 100?')
  // A multi-dish addition is planned against a single menu and committed in one write.
  const parts = input
    .split(/\s+(?:and|aur|plus|\+)\s+|,\s*/)
    .map((x) => parse(x))
    .filter((x) => x.f?.query)
  if (parts.length > 1 && !swap) {
    if (parts.length > 5 || /\b(?:show|suggest|compare|find)\b/.test(s))
      return ask('Which dish would you like me to look up first?')
    const searches = []
    for (const part of parts) {
      const args = {
        ...constraints(f),
        ...part.f,
        restaurant_id: f.restaurant_id,
        quantity: part.qty || 1,
        max_total: remaining,
        sort_by: 'price',
        exclude_allergens: f.exclude_allergens,
      }
      searches.push((await call('search_restaurants', args)).restaurants)
    }
    const common = searches[0]
      .map((r) => r.id)
      .filter((id) => searches.every((xs) => xs.some((r) => r.id === id)))
    for (const id of common) {
      const list = searches.map((xs, i) => ({
        ...xs.find((r) => r.id === id).matching_dishes[0],
        quantity: parts[i].qty || 1,
      }))
      if (list.reduce((n, d) => n + d.price * d.quantity, 0) > remaining) continue
      const counts = new Map()
      for (const d of [...keep, ...list]) counts.set(d.id, (counts.get(d.id) || 0) + d.quantity)
      const items = Array.from(counts, ([dish_id, quantity]) => ({ dish_id, quantity }))
      return preview(
        await call('update_cart', { revision: c.revision, items, max_total: f.max_total }),
        f,
      )
    }
    return ask(
      'I couldn’t fit all of those items in one kitchen and budget. Which dish matters most?',
      'unavailable',
    )
  }
  const filters = { ...f, quantity, max_total: remaining }
  const hits = (await call('search_restaurants', filters)).restaurants
  if (!hits.length) {
    const blocked =
      f.query &&
      ((/egg/.test(f.query) && p.allergens.includes('egg')) ||
        (/prawn|crab/.test(f.query) && p.allergens.includes('shellfish')) ||
        (/paneer/.test(f.query) && p.allergens.includes('dairy')) ||
        (/meat|chicken|fish|prawn|crab|mutton/.test(f.query) && p.diet !== 'nonveg'))
    const high = quantity > 1 && remaining / quantity < 100
    const msg = blocked
      ? 'That dish conflicts with your diet or allergens.'
      : high
        ? 'That quantity doesn’t fit your ₹' +
          remaining +
          ' limit or local menu. Any total above ₹2,000 needs two separate confirmations.'
        : 'I found no matching ' +
          (f.query || f.cuisine || 'dish') +
          ' in ' +
          p.city +
          ' within your filters and ₹' +
          remaining +
          ' limit.'
    if (high) return ask(msg + ' Should I look for fewer portions?', 'budget')
    const alt = await call('search_restaurants', {
      ...constraints(f),
      restaurant_id: keep.length ? c.restaurant.id : undefined,
      max_total: remaining,
      quantity,
      sort_by: 'price',
      limit: 3,
    })
    const options = alt.restaurants.map((r) => choice(r, r.matching_dishes[0], quantity))
    return ask(
      msg +
        (options.length
          ? ' Would you like one of these alternatives?'
          : ' Would you like to try a different request?'),
      blocked ? 'refuse' : 'unavailable',
      { options, next: { options, filters: constraints(f), revision: c.revision } },
    )
  }
  const ranked = hits
    .flatMap((r) => r.matching_dishes.map((d) => ({ r, d })))
    .filter(({ d }) => d.id !== old?.id)
  function mealBoost(d) {
    if (/breakfast/.test(s) && /idli|dosa|upma|paratha|vada/i.test(d.name)) return 2
    if (/snack/.test(s) && /puri|chaat|dabeli|vada pav|roll/i.test(d.name)) return 2
    if (/dinner|lunch/.test(s) && /paneer|biryani|thali|bhature|khichdi|dosa|rice|curry/i.test(d.name))
      return 1
    return 0
  }
  const score = (d) =>
    f.sort_by === 'price'
      ? -d.price
      : f.sort_by === 'eta'
        ? -d.eta_minutes
        : d.rating +
          mealBoost(d) -
          d.eta_minutes / 300 -
          (/lunch|dinner|breakfast|meal|light/.test(s) && placesDessert(d) ? 4 : 0)
  function placesDessert(d) {
    return hits.find((r) => r.id === d.restaurant_id)?.cuisine === 'Desserts'
  }
  ranked.sort((a, b) => score(b.d) - score(a.d))
  const seen = new Set(),
    options = []
  for (const { r, d } of ranked) {
    const key = d.name.split(' (')[0]
    if (!seen.has(key)) {
      seen.add(key)
      options.push(choice(r, d, quantity))
    }
    if (options.length === 3) break
  }
  if (!options.length)
    return ask('There isn’t a different match. Would you like to change the filters?', 'unavailable')
  if (
    !swap &&
    (/\b(show|browse|suggest|recommend|options|find|list|menu|what|which|compare)\b/.test(s) ||
      s.includes(' or ')) &&
    !/^order\b/.test(s)
  ) {
    return ask('These fit your preferences in ' + p.city + '. Which one would you like?', 'options', {
      options,
      next: { options, filters: constraints(f), revision: c.revision },
    })
  }
  const pick = options[0]
  const menu = await call('get_menu', { ...filters, restaurant_id: ranked[0].r.id })
  check(
    menu.restaurant.is_open && menu.dishes.some((d) => d.id === pick.id),
    'STALE',
    'That dish is no longer available.',
  )
  const updated = swap
    ? await call('update_cart', {
        revision: c.revision,
        items: [...keep.map(item), { dish_id: pick.id, quantity }],
        max_total: f.max_total,
      })
    : await call('add_to_cart', {
        dish_id: pick.id,
        quantity,
        revision: c.revision,
        max_total: f.max_total,
      })
  return preview(updated, f, parsed.hinglish ? 'Bilkul! ' : swap ? 'Swapped ' + old.name + ' for ' : '')
}
export async function turn(env, uid, token, text, emit) {
  const u = await load(env.DB, uid)
  // Consume the dialogue slot before acting. A concurrent or unrelated turn cannot reuse a yes.
  changed(
    await write(
      env.DB,
      "UPDATE accounts SET turn=turn+1,dialog='{}' WHERE id=? AND turn=?",
      uid,
      u.turn,
    ),
  )
  const { next, ...result } = await respond(env, u, text, client(env, token, emit))
  if (next)
    changed(
      await write(
        env.DB,
        'UPDATE accounts SET dialog=? WHERE id=? AND turn=? AND rev=?',
        JSON.stringify(next),
        uid,
        u.turn + 1,
        next.revision ?? u.rev,
      ),
    )
  return result
}
