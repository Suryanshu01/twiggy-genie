import {
  createElement,
  MapPin,
  ChevronDown,
  History,
  VolumeX,
  Volume2,
  UserRound,
  ShoppingBag,
  Mic,
  ArrowUp,
  ShieldCheck,
  Plus,
  Minus,
  X,
  Clock3,
  IndianRupee,
  Sparkles,
  Leaf,
  Wallet,
  Shield,
  PenLine,
  UsersRound,
  Star,
  Flame,
  Utensils,
  Check,
  Trash2,
  LogOut,
} from 'lucide'
const icons = {
  map: MapPin,
  down: ChevronDown,
  history: History,
  muted: VolumeX,
  sound: Volume2,
  user: UserRound,
  bag: ShoppingBag,
  mic: Mic,
  up: ArrowUp,
  shield: ShieldCheck,
  plus: Plus,
  minus: Minus,
  x: X,
  clock: Clock3,
  money: IndianRupee,
  magic: Sparkles,
  leaf: Leaf,
  wallet: Wallet,
  allergy: Shield,
  edit: PenLine,
  group: UsersRound,
  star: Star,
  flame: Flame,
  food: Utensils,
  check: Check,
  trash: Trash2,
  logout: LogOut,
}
const icon = (n) => createElement(icons[n], { 'aria-hidden': 'true' }).outerHTML
const $ = (s) => document.querySelector(s)
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const html = (s, v) => ($(s).innerHTML = v)
for (const i of document.querySelectorAll('[data-i]')) i.outerHTML = icon(i.dataset.i)
const chat = $('#conversation'),
  modal = $('#modal'),
  input = $('#input'),
  panel = $('aside'),
  scroll = $('#scroll')
const diet = { veg: 'Vegetarian', nonveg: 'Non-vegetarian', jain: 'Jain', eggetarian: 'Eggetarian' }
const nice = (s) => s[0].toUpperCase() + s.slice(1).replaceAll('_', ' ')
let config,
  state,
  busy = false,
  source,
  spoken = false,
  recognition,
  timer,
  groupKey = location.hash.match(/^#join=([0-9a-f]{64})$/)?.[1],
  seq = 0
const sayButton = (label, msg, cls = 'chip') =>
  `<button class="${cls}" data-say="${esc(msg)}">${label}</button>`
const action = (act, label, cls = 'chip') => `<button data-act="${act}" class="${cls}">${label}</button>`
function toast(text) {
  clearTimeout(timer)
  const el = $('#toast')
  el.textContent = text
  el.hidden = false
  timer = setTimeout(() => (el.hidden = true), 4500)
}
function report(e) {
  if (modal.open && $('.err')) $('.err').textContent = e.message
  else toast(e.message)
}
async function api(path, body, method) {
  const r = await fetch('/api/' + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await r.json()
  if (!r.ok) throw Object.assign(Error(data.message), { status: r.status })
  return data
}
function open(title, content) {
  modal.innerHTML = `<div class="between"><h2>${esc(title)}</h2><button data-act="close" aria-label="Close" class="close">${icon('x')}</button></div>${content}<p class="err" role="alert"></p>`
  if (!modal.open) modal.showModal()
}
function atBottom() {
  scroll.scrollTop = scroll.scrollHeight
}
function showChat() {
  $('#welcome').hidden = true
  chat.hidden = false
  $('.new').hidden = false
}
function reset() {
  chat.replaceChildren()
  chat.hidden = true
  $('#welcome').hidden = false
  $('.new').hidden = true
  input.value = ''
  input.style.height = 'auto'
  scroll.scrollTop = 0
}
function voice(text) {
  if (!spoken || !window.speechSynthesis) return
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'en-IN'
  speechSynthesis.speak(u)
}
function listen() {
  if (recognition) return recognition.stop()
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!Speech) return toast('Voice input requires a browser with speech recognition, such as Chrome.')
  const r = new Speech()
  recognition = r
  r.lang = 'en-IN'
  r.interimResults = false
  r.onresult = (e) => {
    input.value = e.results[0][0].transcript
    input.dispatchEvent(new Event('input'))
    input.focus()
  }
  r.onerror = (e) => toast('Voice input unavailable (' + e.error + '). Try typing your request.')
  r.onend = () => {
    recognition = null
    $('.mic').classList.remove('recording')
  }
  $('.mic').classList.add('recording')
  r.start()
}
function paint() {
  const { profile: p, cart: c, picks, meal, orders } = state
  $('#town').textContent = p.city
  $('#location').title = p.address
  $('.profile').innerHTML = state.guest ? icon('user') : esc(p.name[0].toUpperCase())
  html(
    '#tiles',
    picks
      .map((t) =>
        sayButton(
          `<span class="photo ${t.icon ? 'symbol ' + t.icon : 'p' + t.photo}">${t.icon ? icon(t.icon) : ''}</span><span class="tiletext"><span><strong>${esc(t.title)}</strong><small>${t.hint}</small></span>${icon('plus')}</span>`,
          t.text,
          'tile',
        ),
      )
      .join(''),
  )
  html(
    '#quick',
    sayButton(icon('money') + 'Under ₹250', 'Show me dishes under ₹250') +
      sayButton(icon('clock') + 'In 30 min', 'Show dishes that arrive within 30 minutes') +
      sayButton(icon('magic') + 'Surprise me', 'Surprise me with a ' + meal) +
      (orders.some((o) => o.status !== 'CANCELLED')
        ? sayButton(icon('history') + 'My usual', 'My usual')
        : ''),
  )
  $('#quick button:nth-child(3)').title = 'A pick for ' + meal
  const n = c.items.reduce((a, x) => a + x.quantity, 0)
  $('#number').textContent = $('#badge').textContent = n
  html(
    '#cart',
    !n
      ? `<div class="empty"><img src="/basket.svg" alt=""><h3>Your cart is empty</h3><p>Dishes you add will appear here.</p></div>`
      : `
 <h3>${esc(c.restaurant.name)}</h3><p class="sub">${esc(c.restaurant.cuisine)} · ${c.eta_minutes} min away</p>
 ${c.items
   .map(
     (
       d,
     ) => `<div class="line"><div class="between"><strong>${esc(d.name)}</strong><span>₹${d.subtotal}</span></div>
 <div class="between" style="margin-top:10px"><small>₹${d.price} each</small><div class="qty"><button data-qty="-1" data-id="${d.id}" aria-label="Remove one ${esc(d.name)}">${icon(d.quantity === 1 ? 'trash' : 'minus')}</button>${d.quantity}<button data-qty="1" data-id="${d.id}" aria-label="Add one ${esc(d.name)}">${icon('plus')}</button></div></div></div>`,
   )
   .join('')}
 <div class="between total"><strong>Total</strong><strong>₹${c.total}</strong></div>
 ${sayButton('Review order', 'Review cart', 'primary')}${action('invite', icon('group') + (state.sharing ? 'Manage group' : 'Start group order'), 'link')}
 ${action('clear', 'Clear cart', 'link')}`,
  )
  html(
    '#preferences',
    `<div class="between"><h3>Preferences</h3>${action('prefs', icon('edit') + 'Edit', 'edit')}</div>
 <div class="pref ${p.diet === 'veg' || p.diet === 'jain' ? 'veg' : ''}">${icon(p.diet === 'nonveg' ? 'food' : 'leaf')}<span>Diet</span><strong>${diet[p.diet]}</strong></div>
 <div class="pref">${icon('allergy')}<span>Allergens</span><strong>${p.allergens.map(nice).join(', ') || 'None'}</strong></div>
 <div class="pref">${icon('wallet')}<span>Budget</span><strong>₹${p.budget}</strong></div>`,
  )
}
async function refresh() {
  const n = ++seq,
    s = await api('state')
  if (n !== seq) return
  if (state && state.cart.revision !== s.cart.revision)
    for (const b of chat.querySelectorAll('[data-say="Yes"]')) b.disabled = true
  state = s
  paint()
}
function connect() {
  source?.close()
  source = new EventSource('/api/events')
  source.addEventListener('state', async (e) => {
    const { orders, revision } = JSON.parse(e.data)
    if (!state) return
    let changes = orders.filter((o) =>
      state.orders.some((k) => k.order_id === o.order_id && k.status !== o.status),
    )
    if (
      changes.length ||
      revision !== state.cart.revision ||
      orders[0]?.order_id !== state.orders[0]?.order_id
    ) {
      for (const o of changes) {
        const text = o.order_id + ' · ' + nice(o.status.toLowerCase())
        if (!chat.hidden) {
          chat.insertAdjacentHTML('beforeend', '<div class="status">' + esc(text) + '</div>')
          atBottom()
        } else toast(text)
      }
      await refresh()
      if (modal.open && $('#history')) showOrders()
    }
  })
}
async function boot() {
  try {
    config = await api('config')
    try {
      await refresh()
    } catch (e) {
      if (e.status !== 401) throw e
      await api('eval/token', {})
      await refresh()
    }
    connect()
    if (groupKey) await groupMenu()
  } catch (e) {
    report(e)
  }
}
function preferences() {
  const p = state.profile
  const opts = (obj, x) =>
    Object.entries(obj)
      .map(
        ([val, name]) =>
          `<option value="${esc(val)}" ${val === x ? 'selected' : ''}>${esc(name)}</option>`,
      )
      .join('')
  open(
    'Your preferences',
    `<form id="prefs">
 <div class="row"><label>City<select name="city">${opts(Object.fromEntries(Object.keys(config.centres).map((x) => [x, x])), p.city)}</select></label>
 <label>Budget (₹)<input name="budget" type="number" min="1" max="100000" required value="${p.budget}"></label></div>
 <label>Delivery address<input name="address" maxlength="180" required value="${esc(p.address)}"></label>
 <details><summary>Delivery pin · optional</summary><p class="sub">ETA uses the city centre unless you set a pin.</p>
 <div class="row"><label>Latitude<input name="lat" value="${p.lat ?? ''}" type="number" min="-90" max="90" step="any"></label><label>Longitude<input name="lng" value="${p.lng ?? ''}" type="number" min="-180" max="180" step="any"></label></div></details>
 <label>Diet<select name="diet">${opts(diet, p.diet)}</select></label>
 <fieldset><legend>Allergens to exclude</legend><div class="checks">${config.allergens.map((a) => `<label><input name="allergens" type="checkbox" value="${a}" ${p.allergens.includes(a) ? 'checked' : ''}>${nice(a)}</label>`).join('')}</div></fieldset>
 <p class="sub">Filters use menu labels. Cross-contact can’t be verified.${state.cart.items.length ? ' Saving resets your cart and group link.' : ''}</p>
 <button class="primary">Save preferences</button></form>`,
  )
  const f = $('#prefs')
  f.city.onchange = () => {
    f.address.value = 'City centre, ' + f.city.value
    f.lat.value = f.lng.value = ''
  }
  f.onsubmit = async (e) => {
    e.preventDefault()
    const fd = new FormData(f),
      body = {
        ...Object.fromEntries(fd),
        name: p.name,
        budget: +f.budget.value,
        allergens: fd.getAll('allergens'),
      }
    for (const k of ['lat', 'lng'])
      if (body[k] === '') delete body[k]
      else body[k] = +body[k]
    try {
      await api('profile', body, 'PUT')
      await refresh()
      reset()
      modal.close()
      panel.classList.remove('open')
      toast('Preferences saved')
    } catch (e) {
      report(e)
    }
  }
}
function account() {
  open(
    state.guest ? 'Guest account' : state.profile.name,
    `<p class="sub">${state.guest ? 'Sign in to keep order history across devices. Your guest cart stays separate.' : 'Your preferences and orders are saved.'}</p><div class="stack">${action('prefs', 'Edit preferences')}${action('orders', 'Order history')}${state.guest ? action('login', 'Log in', 'primary') + action('signup', 'Create account') : action('logout', icon('logout') + 'Sign out', 'primary')}</div>`,
  )
}
function auth(mode) {
  const create = mode === 'signup'
  open(
    create ? 'Create account' : 'Welcome back',
    `<form id="auth">${create ? '<label>Name<input name="display" maxlength="40" required></label>' : ''}<label>Email<input name="email" type="email" autocomplete="email" required></label><label>Password<input type="password" name="password" autocomplete="${create ? 'new' : 'current'}-password" minlength="10" maxlength="128" required placeholder="At least 10 characters"></label><button class="primary">${create ? 'Create account' : 'Log in'}</button></form>${action(create ? 'login' : 'signup', create ? 'Already registered? Log in' : 'Create an account', 'link')}`,
  )
  $('#auth').onsubmit = async (e) => {
    e.preventDefault()
    const f = e.target
    const body = Object.fromEntries(new FormData(f))
    if (create) body.profile = { ...state.profile, name: body.display }
    try {
      await api(mode, body)
      source?.close()
      modal.close()
      reset()
      await refresh()
      connect()
    } catch (err) {
      report(err)
    }
  }
}
function showOrders() {
  open(
    'Your orders',
    `<div id="history">${
      state.orders
        .map(
          (
            o,
          ) => `<div class="order"><div class="between"><strong>${esc(o.restaurant.name)}</strong><b>₹${o.total}</b></div><small>${o.order_id} · ${new Date(o.created_at).toLocaleDateString('en-IN')}</small>
 <p class="sub">${esc(o.items.map((d) => d.quantity + ' × ' + d.name).join(', '))}</p><div class="status">${nice(o.status.toLowerCase())}</div><div class="actions">${sayButton('Track', 'Track ' + o.order_id)}${['PLACED', 'ACCEPTED'].includes(o.status) ? sayButton('Cancel order', 'Cancel ' + o.order_id) : ''}</div></div>`,
        )
        .join('') || '<p class="sub">You haven’t placed an order yet.</p>'
    }</div>`,
  )
}
async function invite() {
  const body = state.sharing ? null : await api('group', {})
  if (body) sessionStorage.setItem('share', body.key)
  const key = sessionStorage.getItem('share')
  const link = location.origin + '/#join=' + key
  await refresh()
  open(
    'Group order',
    `<div class="stack"><p>Anyone with this link can see the cart and add food from this kitchen for one hour. Only you can check out.</p>${key ? '<input readonly id="share" value="' + esc(link) + '">' + action('copy', 'Copy invite link', 'primary') : '<p>End sharing and create a new link on this device.</p>'}${action('stop', 'End sharing')}</div>`,
  )
}
async function groupMenu() {
  const g = await api('group/' + groupKey)
  open(
    'Join ' + g.restaurant,
    `<p class="sub">Group cart · ₹${g.total}. Check the labels for your own allergies. The host’s limits also apply.</p><div class="list">${g.dishes.map((d) => `<button class="option" data-group="${d.id}" data-rev="${g.revision}">${esc(d.name)} · ₹${d.price}<small>${d.veg_type} · ${d.allergens.join(', ') || 'No listed allergens'} · Add one</small></button>`).join('') || '<p>No remaining dishes fit the group budget.</p>'}</div>`,
  )
}
function renderReply(root, r) {
  const area = root.querySelector('.answer')
  area.textContent = r.message
  if (r.preview) {
    const x = r.preview
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="bill"><strong>${esc(x.restaurant.name)}</strong>${x.items.map((d) => `<div class="between"><span>${d.quantity} × ${esc(d.name)}</span><strong>₹${d.subtotal}</strong></div><small>${d.veg_type} · Spice ${d.spice_level}/5 · ${d.allergens.map(nice).join(', ') || 'No listed allergens'}</small>`).join('')}<div class="actions">${sayButton(r.kind === 'second' ? 'Yes, confirm ₹' + x.total : 'Yes, place order', 'Yes', 'primary')}${sayButton('No, keep cart', 'No')}</div></div>`,
    )
  }
  for (const d of r.options || [])
    root.insertAdjacentHTML(
      'beforeend',
      sayButton(
        `${d.quantity} × ${esc(d.name)} · ₹${d.price * d.quantity}<small>${esc(d.restaurant)} · ★ ${d.rating} · ${d.eta_minutes} min · Spice ${d.spice_level}/5</small>`,
        'Add ' + d.id + ' x' + d.quantity,
        'option',
      ),
    )
  if (r.order)
    root.insertAdjacentHTML(
      'beforeend',
      '<div class="actions">' + action('orders', 'View orders') + '</div>',
    )
  voice(r.message)
}
async function send(text) {
  text = text.trim()
  if (busy || !text || !state) return
  busy = true
  modal.close()
  panel.classList.remove('open')
  showChat()
  for (const b of chat.querySelectorAll('[data-say]')) b.disabled = true
  input.value = ''
  input.style.height = 'auto'
  $('.send').disabled = true
  chat.insertAdjacentHTML(
    'beforeend',
    `<div class="msg user">${esc(text)}</div><div class="msg"><img src="/genie.svg" alt="Genie"><div class="reply"><details hidden><summary></summary></details><p class="answer">Thinking…</p></div></div>`,
  )
  const root = chat.lastElementChild.lastElementChild,
    trace = root.querySelector('details'),
    answer = root.querySelector('p')
  let buffer = '',
    content = '',
    calls = 0,
    final
  atBottom()
  try {
    const resp = await fetch('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ text }),
      headers: { 'content-type': 'application/json' },
    })
    if (!resp.ok) throw Error((await resp.json()).message)
    const reader = resp.body.pipeThrough(new TextDecoderStream()).getReader()
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += value
      const events = buffer.split('\n\n')
      buffer = events.pop()
      for (const raw of events) {
        const [a, b] = raw.split('\n'),
          type = a.slice(7),
          d = JSON.parse(b.slice(6))
        if (type === 'tool') {
          trace.hidden = false
          calls++
          trace.querySelector('summary').textContent = 'Using ' + d.name.replaceAll('_', ' ') + '…'
          trace.insertAdjacentHTML(
            'beforeend',
            '<div>' + esc(d.name + ' ' + JSON.stringify(d.args)) + '</div>',
          )
        } else if (type === 'result') {
          trace.lastElementChild.textContent += ' · ' + d.summary + ' · ' + d.ms + ' ms'
          trace.querySelector('summary').textContent = calls + ' MCP tool call' + (calls > 1 ? 's' : '')
        } else if (type === 'delta') {
          content += d
          answer.textContent = content
        } else if (type === 'done') final = d
        else if (type === 'failure') throw Error(d.message)
      }
      atBottom()
    }
    if (!final) throw Error('Connection interrupted. Review the cart before continuing.')
    await refresh()
    renderReply(root, final)
  } catch (e) {
    answer.textContent = e.message
    await refresh().catch(report)
  } finally {
    busy = false
    $('.send').disabled = false
    atBottom()
  }
}
const actions = {
  home: async () => {
    if (!busy) {
      await api('chat/reset', {})
      modal.close()
      panel.classList.remove('open')
      reset()
    }
  },
  prefs: preferences,
  profile: account,
  login: () => auth('login'),
  signup: () => auth('signup'),
  orders: async () => {
    await refresh()
    showOrders()
  },
  logout: async () => {
    await api('logout', {})
    sessionStorage.removeItem('share')
    location.reload()
  },
  close: () => modal.close(),
  hidecart: () => panel.classList.remove('open'),
  cart: () => panel.classList.add('open'),
  mic: listen,
  sound: () => {
    if (!window.speechSynthesis) return toast('Read aloud is unavailable in this browser.')
    spoken = !spoken
    html('#sound', icon(spoken ? 'sound' : 'muted'))
    if (!spoken) window.speechSynthesis?.cancel()
    toast(spoken ? 'Read aloud on' : 'Read aloud off')
  },
  clear: () => send('Clear cart'),
  invite,
  copy: async () => {
    const el = $('#share')
    el.select()
    await navigator.clipboard.writeText(el.value)
    $('.err').textContent = 'Copied.'
  },
  stop: async () => {
    await api('group', null, 'DELETE')
    sessionStorage.removeItem('share')
    await refresh()
    modal.close()
  },
}
document.addEventListener('click', async (e) => {
  const button = e.target.closest('button')
  if (!button) return
  const { act, say, qty, id, group, rev } = button.dataset
  try {
    if (act) await actions[act]()
    else if (say) await send(say)
    else if (qty && !busy) {
      const c = state.cart
      await api(
        'cart',
        {
          items: c.items
            .map((d) => ({ dish_id: d.id, quantity: d.quantity + (d.id === id ? +qty : 0) }))
            .filter((d) => d.quantity),
          revision: c.revision,
        },
        'PUT',
      )
      await refresh()
    } else if (group) {
      await api('group/' + groupKey, { dish_id: group, quantity: 1, revision: +rev })
      await groupMenu()
      $('.err').textContent = 'Added to the group cart.'
    }
  } catch (e) {
    report(e)
  }
})
$('#composer').onsubmit = (e) => {
  e.preventDefault()
  send(input.value)
}
input.oninput = () => {
  input.style.height = 'auto'
  input.style.height = input.scrollHeight + 'px'
}
input.onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    send(input.value)
  }
}
boot()
