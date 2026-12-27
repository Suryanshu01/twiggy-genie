import { z } from 'zod'
import { check, Rule, catalogue, centres, allergens, parseProfile } from './catalog.js'
import { authenticate, session, resetProfile, load, hash, random, one, write } from './store.js'
import { cart, add, history, execute, tools } from './commerce.js'
import { mcp, errorOf } from './mcp.js'
import { turn } from './genie.js'

const json = (body, status = 200, extra = {}) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', ...extra } })
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const decoder = new TextEncoder()
function events(req, run) {
  let stopped = false
  const stream = new ReadableStream({
    async start(ctrl) {
      function emit(type, data) {
        if (!stopped && !req.signal.aborted)
          ctrl.enqueue(decoder.encode('event: ' + type + '\ndata: ' + JSON.stringify(data) + '\n\n'))
      }
      try {
        await run(emit, () => stopped || req.signal.aborted)
      } catch (e) {
        emit('failure', errorOf(e))
      } finally {
        if (!stopped) ctrl.close()
      }
    },
    cancel() {
      stopped = true
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}
async function body(req) {
  check(
    req.headers.get('content-type')?.includes('application/json'),
    'JSON',
    'Use application/json.',
    415,
  )
  const text = await req.text()
  check(text.length <= 65536, 'LENGTH', 'Request too large.', 413)
  try {
    return JSON.parse(text)
  } catch {
    throw new Rule('JSON', 'Malformed JSON.', 400)
  }
}
const limits = new Map()
function rate(key, max) {
  const now = Date.now()
  if (limits.size > 5000) for (const [k, v] of limits) if (v.end < now) limits.delete(k)
  const prev = limits.get(key)
  const bucket = prev && prev.end > now ? prev : { n: 0, end: now + 60000 }
  limits.set(key, bucket)
  check(++bucket.n <= max, 'RATE', 'Please slow down and try again shortly.', 429)
}
function suggest(p) {
  const h = (new Date().getUTCHours() + 5 + (new Date().getUTCMinutes() >= 30 ? 1 : 0)) % 24
  const meal =
    h < 6
      ? 'late-night snack'
      : h < 11
        ? 'breakfast'
        : h < 16
          ? 'lunch'
          : h < 19
            ? 'evening snack'
            : 'dinner'
  const wishes = [
    { query: 'kadai paneer', max_price: 299 },
    { query: 'masala dosa' },
    { query: 'gulab jamun', max_price: 149 },
  ]
  const picks = wishes.map((f, i) => {
    const hits = catalogue(p, { ...f, sort_by: 'rating' }).restaurants
    return hits.length
      ? {
          title: ['Kadai paneer', 'Masala dosa', 'Gulab jamun'][i],
          text: ['Kadai paneer under ₹300', 'Order masala dosa', 'Gulab jamun under ₹150'][i],
          hint: ['Under ₹300', 'South Indian', 'Under ₹150'][i],
          photo: i,
        }
      : null
  })
  const alternatives = [
    { title: 'Something spicy', text: 'Show me spicy options', hint: 'Spice level 4+', icon: 'flame' },
    { title: 'Quick bites', text: 'Show me the fastest options', hint: 'Fastest nearby', icon: 'clock' },
    { title: 'Top rated', text: 'Show me the top rated dishes', hint: 'Local favourites', icon: 'star' },
  ]
  return { meal, picks: picks.map((x, i) => x || alternatives[i]) }
}
export async function handle(req, env, assets) {
  try {
    const url = new URL(req.url),
      path = url.pathname.replace(/^\/v1(?=\/|$)/, '').replace(/\/$/, '') || '/',
      method = req.method,
      post = method === 'POST',
      get = method === 'GET'
    const db = env.DB,
      ms = env.STEP_MS || 20000
    if (get && Object.hasOwn(assets, path)) {
      const [type, bytes] = assets[path]
      return new Response(bytes, {
        headers: {
          'content-type': type,
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer',
          'cache-control': path === '/' ? 'no-cache' : 'public,max-age=300',
          'content-security-policy':
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'",
        },
      })
    }
    if (path === '/health')
      return json({ ok: !!(await one(db, 'SELECT EXISTS(SELECT 1 FROM accounts LIMIT 1) AS n')) })
    const origin = req.headers.get('origin')
    if (origin) {
      check(/^https?:\/\//.test(origin), 'ORIGIN', 'Origin not allowed.', 403)
      const incoming = new URL(origin)
      const allowed = env.ALLOWED_ORIGINS?.split(',') || []
      check(
        incoming.host === url.host ||
          allowed.includes(origin) ||
          (/^localhost$|^127\.0\.0\.1$/.test(incoming.hostname) &&
            ['localhost', '127.0.0.1'].includes(url.hostname)),
        'ORIGIN',
        'Origin not allowed.',
        403,
      )
    }
    const ip = req.headers.get('cf-connecting-ip') || env.IP || 'local'
    const bearer = req.headers.get('authorization')?.match(/^Bearer ([a-f0-9]+)$/i)?.[1] || ''
    if (path === '/mcp' || path === '/api/mcp') {
      // Only the managed Worker's reserved path receives a trusted gateway identity.
      // The public API and standalone server always require the Twiggy bearer.
      if (
        post &&
        env.SITE_GATEWAY &&
        url.pathname === '/mcp' &&
        req.headers.has('oai-authenticated-user-id') &&
        !bearer
      ) {
        const msg = await body(req.clone())
        if (msg.method === 'server/discover')
          return json({
            jsonrpc: '2.0',
            id: msg.id,
            result: { supportedVersions: ['2026-07-28'], capabilities: { tools: {} } },
          })
        if (msg.method === 'tools/list')
          return json({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              tools: Object.entries(tools).map(([name, t]) => ({
                name,
                description: t.description,
                inputSchema: z.toJSONSchema(t.input),
                outputSchema: z.toJSONSchema(t.output),
              })),
            },
          })
        const principal = 'site-' + (await hash(req.headers.get('oai-authenticated-user-id')))
        await write(
          db,
          'INSERT OR IGNORE INTO accounts(id,profile) VALUES (?,?)',
          principal,
          JSON.stringify(parseProfile({})),
        )
        return await mcp(req, env, null, principal)
      }
      return await mcp(req, env, bearer)
    }
    if (get && path === '/api/config') return json({ centres, allergens })
    if (post && ['/api/signup', '/api/login', '/api/eval/token'].includes(path)) {
      const trial = path.includes('eval')
      rate(ip + (trial ? 'eval' : 'auth'), trial ? 180 : 15)
      const { token } = await session(db, path.slice(5), await body(req))
      if (trial) return json({ token }, 200, { 'set-cookie': cookie(req, token, 86400) })
      return json({ ok: true }, 200, { 'set-cookie': cookie(req, token, 604800) })
    }
    if (path.startsWith('/api/group/')) {
      const key = await hash(path.split('/').at(-1))
      const owner = await one(
        db,
        'SELECT id FROM accounts WHERE share=? AND share_until>?',
        key,
        Date.now(),
      )
      check(owner, 'GROUP', 'This group link has expired or been closed.', 404)
      const u = await load(db, owner.id)
      if (post) {
        rate(key, 40)
        const { dish_id, quantity, revision } = tools.add_to_cart.input.parse(await body(req))
        await add(db, u, { dish_id, quantity, revision }, key)
        return json({ ok: true })
      }
      const c = cart(u)
      check(c.restaurant, 'GROUP', 'The host needs to add the first dish.')
      const menu = catalogue(u.profile, { restaurant_id: c.restaurant.id }, true)
      return json({
        restaurant: c.restaurant.name,
        items: c.items,
        total: c.total,
        revision: c.revision,
        dishes: menu.dishes.filter((d) => d.price + c.total <= c.budget),
      })
    }
    const token = bearer || req.headers.get('cookie')?.match(/(?:^|;\s*)twiggy=([a-f0-9]+)/)?.[1] || ''
    const uid = await authenticate(db, token)
    if (post && path === '/api/logout') {
      await write(db, 'DELETE FROM sessions WHERE digest=?', await hash(token))
      return json({ ok: true }, 200, { 'set-cookie': cookie(req, '', 0) })
    }
    if (get && path === '/api/state') {
      const u = await load(db, uid)
      return json({
        profile: u.profile,
        guest: !u.email,
        cart: cart(u),
        orders: await history(db, uid, ms),
        sharing: u.share_until > Date.now(),
        ...suggest(u.profile),
      })
    }
    if (method === 'PUT' && path === '/api/profile')
      return json(await resetProfile(db, await load(db, uid), await body(req)))
    if (path === '/api/group' && (post || method === 'DELETE')) {
      const u = await load(db, uid),
        key = random()
      if (post) check(u.cart.length, 'EMPTY', 'Add a dish before inviting friends.')
      await write(
        db,
        'UPDATE accounts SET share=?,share_until=? WHERE id=?',
        post ? await hash(key) : null,
        post ? Date.now() + 3600000 : null,
        uid,
      )
      return json(post ? { key } : { ok: true })
    }
    if (post && path === '/api/chat/reset') {
      await write(
        db,
        "UPDATE accounts SET dialog='{}',turn=turn+1,ticket=NULL,expires=NULL,phase=0 WHERE id=?",
        uid,
      )
      return json({ ok: true })
    }
    if (post && path === '/api/chat') {
      rate(uid, 80)
      const { text } = z.object({ text: z.string().trim().min(1).max(600) }).parse(await body(req))
      return events(req, async (emit) => {
        const result = await turn(env, uid, token, text, emit)
        for (const chunk of result.message.match(/.{1,18}(?:\s|$)|\S+\s*/gu) || []) {
          emit('delta', chunk)
          if (!env.FAST) await wait(24)
        }
        emit('done', result)
      })
    }
    if (get && path === '/api/events') {
      return events(req, async (emit, stopped) => {
        let prior = ''
        for (let i = 0; i < 45 && !stopped(); i++) {
          const u = await one(db, 'SELECT rev FROM accounts WHERE id=?', uid)
          const orders = (await history(db, uid, ms)).map(({ order_id, status }) => ({
            order_id,
            status,
          }))
          const value = { revision: u.rev, orders }
          if (prior !== JSON.stringify(value)) {
            emit('state', value)
            prior = JSON.stringify(value)
          } else if (i % 7 === 0) emit('heartbeat', {})
          await wait(Math.min(ms, 2000))
        }
      })
    }
    const mapping = {
      'GET /api/restaurants': 'search_restaurants',
      'GET /api/cart': 'view_cart',
      'POST /api/cart': 'add_to_cart',
      'PUT /api/cart': 'update_cart',
      'POST /api/orders/preview': 'preview_order',
      'POST /api/orders': 'place_order',
      'GET /api/orders': 'order_history',
    }
    let name = mapping[method + ' ' + path],
      args = {}
    if (get && path === '/api/restaurants') {
      for (const [key, v] of url.searchParams)
        args[key] = [
          'query',
          'city',
          'diet',
          'veg_type',
          'cuisine',
          'sort_by',
          'restaurant_id',
        ].includes(key)
          ? v
          : key === 'exclude_allergens'
            ? v.split(',')
            : v === 'true' || v === 'false'
              ? v === 'true'
              : Number(v)
    } else if (get && /^\/api\/restaurants\/R\d{3}\/menu$/.test(path)) {
      name = 'get_menu'
      args = { restaurant_id: path.split('/')[3] }
    } else if (get && /^\/api\/orders\/TG-[A-F0-9]+$/.test(path)) {
      name = 'track_order'
      args = { order_id: path.split('/')[3] }
    } else if (post && /^\/api\/orders\/TG-[A-F0-9]+\/cancel$/.test(path)) {
      name = 'cancel_order'
      args = { order_id: path.split('/')[3] }
    } else if (name && !get) args = await body(req)
    check(name, 'NOT_FOUND', 'Unknown endpoint.', 404)
    return json(await execute(env, uid, name, args))
  } catch (e) {
    const status = e.status || (e instanceof z.ZodError ? 422 : 500)
    return json(
      errorOf(e),
      status,
      status === 401 ? { 'WWW-Authenticate': 'Bearer realm="Twiggy"' } : {},
    )
  }
}
function cookie(req, value, age) {
  return (
    'twiggy=' +
    value +
    '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
    age +
    (req.url.startsWith('https:') || req.headers.get('x-forwarded-proto') === 'https' ? '; Secure' : '')
  )
}
