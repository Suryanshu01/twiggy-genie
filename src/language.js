import { foods, places, centres, allergyList } from './catalog.js'
import { z } from 'zod'
// Only a vocabulary is read here. All availability, pricing and transactions go through MCP.
const names = [...new Set([...foods.values()].map((d) => d.name.toLowerCase().split(' (')[0]))].sort(
  (a, b) => b.length - a.length,
)
const numbers = {
  one: 1,
  ek: 1,
  two: 2,
  do: 2,
  three: 3,
  teen: 3,
  four: 4,
  chaar: 4,
  five: 5,
  paanch: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  das: 10,
}
const allergens = {
  peanut: 'peanuts?|groundnuts?|moongfali|mungfali',
  tree_nut: 'tree nuts?|almonds?|cashews?|pistachios?',
  egg: 'eggs?|anda',
  dairy: 'dairy|milk|lactose|doodh',
  soy: 'soy|soya',
  shellfish: 'shellfish|prawns?|shrimp|crab',
  gluten: 'wheat|gluten',
  nuts: 'nuts?',
}
export const clean = (s) =>
  s
    .toLowerCase()
    .trim()
    .replace(/(\d),(\d{3})/g, '$1$2')
    .replace(/[-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/, '')
export function count(s) {
  const t = s
    .replace(/\b(?:do you|do not|do i|kar do|bhej do|de do|mangwa do)\b/g, '')
    .replace(/\d+\s*(?:min|rupee|rs|rupay|baje|ke andar)\w*/g, '')
    .replace(/\b(?:under|below|within|budget|upto|above|spice|level|rating|rs|inr)\s*\d+/g, '')
    .replace(/₹\s*\d+/g, '')
  const n = t.match(
    /(?:^|\s)(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|ek|do|teen|chaar|paanch|das)(?=\s|$|x\b)/,
  )?.[1]
  return n ? (numbers[n] ?? Number(n)) : undefined
}
function extractAllergies(s) {
  let list = []
  for (const [name, pattern] of Object.entries(allergens)) {
    if (name === 'nuts' && list.includes('tree_nut')) continue
    const re = new RegExp('\\b(?:' + pattern + ')\\b', 'g')
    for (const m of s.matchAll(re)) {
      const before = s.slice(0, m.index).split(/[,.]/).pop(),
        after = s.slice(m.index + m[0].length)
      if (
        /\b(no|without|avoid|exclude|allergic to|bina|allergies|allergy to|free of)\b[^.]{0,38}$/.test(
          before,
        ) ||
        /^\s*(?:free|allergy|allergic|nahi|mat|se allergy|ke bina)\b/.test(after)
      ) {
        list.push(name)
        s = s.replace(m[0], ' '.repeat(m[0].length))
      }
    }
  }
  return { excluded: allergyList(list), rest: s }
}
const synonyms = [
  [/\bbir+y?anis?\b|\bbiriyanis?\b/g, 'biryani'],
  [/\bdosas?\b/g, 'dosa'],
  [/\bidlis\b/g, 'idli'],
  [/\banda\b/g, 'egg'],
  [/\bgobi\b/g, 'cauliflower'],
  [/\bpanir\b/g, 'paneer'],
  [/\bjamuns\b/g, 'jamun'],
  [/\bdaal\b/g, 'dal'],
  [/\bchili\b/g, 'chilli'],
  [/\bshrimp\b/g, 'prawn'],
  [/\bnoodles?\b/g, 'noodles'],
]
function dishWords(s) {
  for (const [re, w] of synonyms) s = s.replace(re, w)
  const exact = names.find((n) => s.includes(n))
  if (exact) return exact
  const terms = s.match(
    /\b(chicken|paneer|biryani|mutton|fish|prawn|egg|dosa|idli|sambar|vada|pav|chaat|salad|noodles|manchurian|fried rice|khichdi|upma|chole|thali|dal|paratha|rice|rasmalai|brownie|custard|chikki|dabeli|roll|puri|crab|pizza|burger|pasta|sushi|momos|sandwich|cake|coffee|soup|naan|roti|ice cream|tea)\b/g,
  )
  return terms ? [...new Set(terms)].join(' ') : undefined
}
export function parse(s) {
  const { excluded, rest } = extractAllergies(s)
  const f = {}
  if (excluded.length) f.exclude_allergens = excluded
  let text = rest
    .replace(/\bnon veg(?:etarian)?\b/g, 'nonveg')
    .replace(/\b(?:vegetarian|veggie)\b/g, 'veg')
  const mentioned = Object.keys(centres).find((c) => text.includes(c.toLowerCase()))
  if (mentioned) f.city = mentioned
  const named = [...places.values()].find((r) =>
    new RegExp('\\b' + r.name.toLowerCase() + '\\b').test(text),
  )
  const byId = text.match(/\br\d{3}\b/)?.[0]
  if (named || byId) {
    f.restaurant_id = named?.id ?? byId.toUpperCase()
    text = text.replace(named?.name.toLowerCase() || byId, '')
  }
  const source = text.match(/\bfrom\s+([a-z][a-z '’]{1,32}\s*\d{1,3})(?:\b|,)/)?.[1]
  if (source) return { missing: source }
  if (
    !named &&
    !byId &&
    /\bfrom\s+[a-z]/.test(text) &&
    !mentioned &&
    !/from (?:a |any |the |my |an )/.test(text)
  )
    return { missing: text.split('from ').at(-1).split(',')[0] }

  if (/\bjain\b|\b(?:no|without) (?:onions?|garlic|root vegetables)/.test(text)) f.diet = 'jain'
  else if (/\bveg\b|no meat|no chicken|no egg|shakahari/.test(text)) f.diet = 'veg'
  else if (/\beggetarian\b/.test(text)) f.diet = 'eggetarian'
  else if (/\bnonveg\b/.test(text)) f.veg_type = 'nonveg'
  if (/\b(no|without|bina)\s+(chicken|meat|fish)\b/.test(text))
    text = text.replace(/\b(no|without|bina)\s+(chicken|meat|fish)\b/g, '')
  const time = text.match(/(\d+)\s*(?:minutes?|mins?|minut)\b/)?.[1]
  if (time) f.max_eta_minutes = +time
  else if (/half an hour|half hour|aadhe ghante/.test(text)) f.max_eta_minutes = 30
  text = text.replace(/\d+\s*(?:minutes?|mins?|minut)\b/g, '')
  const price =
    text.match(
      /(?:under|below|budget(?: of)?|within|up to|at most|max(?:imum)?|less than|around|cheaper than|for|upto)\s*(?:₹|rs\.?|inr)?\s*(\d{3,5}|\d{1,2}(?=\s*(?:rs|rupees)))/,
    )?.[1] ??
    text
      .match(
        /(?:₹|rs\.?|inr|under|below|within|budget)\s*(\d{1,5})|(\d+)\s*(?:rupees|rs\b|ke andar|se kam|rupay)/,
      )
      ?.slice(1)
      .find(Boolean)
  if (price)
    f.max_total = Math.max(
      0,
      +price - (/\b(under|below|less than|se kam|cheaper than)\b/.test(text) ? 1 : 0),
    )
  const rating = +text.match(/(\d(?:\.\d)?)\s*(?:\+|stars?|rated|rating)/)?.[1]
  if (rating) f.min_rating = rating
  const heat = text.match(/(?:spice(?: level)?|heat)\s*([1-5])/i)
  if (heat) f.min_spice = f.max_spice = +heat[1]
  else if (
    /less spicy|mild|not spicy|low spice|kam (?:teekha|tikha|mirch)|no spice|light|non spicy/.test(text)
  )
    f.max_spice = 2
  else if (/spicy|teekha|tikha|teekhi|chatpata|mirchi|fiery/.test(text)) f.min_spice = 4
  if (/cheap|sasta|budget friendly|cheapest/.test(text)) f.sort_by = 'price'
  else if (/fast|quick|jaldi|asap|soon/.test(text)) f.sort_by = 'eta'
  else if (/best|top rated|highest|recommend/.test(text)) f.sort_by = 'rating'
  for (const name of [
    'south indian',
    'north indian',
    'street food',
    'chinese',
    'healthy',
    'seafood',
    'dessert',
  ]) {
    if (text.includes(name)) f.cuisine = name
  }
  if (/\bsweet(s)?\b|meetha|mithai/.test(text)) f.cuisine = 'Desserts'
  const q = dishWords(text)
  if (q) f.query = q
  const qty = count(text.replace(/\d(?:\.\d)?\s*(?:\+|star|rating)/g, ''))
  const specific = !!(
    q ||
    f.cuisine ||
    f.restaurant_id ||
    f.min_spice ||
    f.max_spice ||
    f.sort_by ||
    f.max_total !== undefined ||
    f.max_eta_minutes ||
    f.min_rating ||
    /lunch|dinner|breakfast|snack|meal|jain|surprise me|kuch bhi|khaana|khana|any food/.test(text)
  )
  return {
    f,
    qty,
    specific,
    excluded,
    hinglish:
      /\b(kuch|kar|do na|chahiye|bina|jaldi|aaj|bhai|teekha|tikha|mujhe|mangwa|meetha|andar|kam)\b/.test(
        s,
      ),
  }
}
// Optional semantic fallback. The only model tool describes preferences; it cannot execute commerce.
const Hint = z.strictObject({
  query: z.string().max(60).optional(),
  cuisine: z.string().max(30).optional(),
  sort_by: z.enum(['rating', 'eta', 'price']).optional(),
  clarify: z.boolean(),
})
export async function hint(env, text) {
  if (!env.LLM_KEY || !env.LLM_MODEL) return null
  try {
    const r = await fetch((env.LLM_URL || 'https://api.openai.com/v1') + '/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(4500),
      headers: { authorization: 'Bearer ' + env.LLM_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: env.LLM_MODEL,
        messages: [
          {
            role: 'system',
            content:
              'Translate food preferences into a catalogue query. Clarify vague, unrelated, unsafe or ambiguous input. Never invent an item. Cuisines: South Indian, North Indian, Street Food, Desserts, Healthy, Chinese, Seafood, Biryani.',
          },
          { role: 'user', content: text },
        ],
        tools: [
          {
            type: 'function',
            function: {
              name: 'describe_food',
              description: 'Suggest read-only search terms.',
              parameters: z.toJSONSchema(Hint),
            },
          },
        ],
        tool_choice: { type: 'function', function: { name: 'describe_food' } },
      }),
    })
    const response = await r.json()
    return Hint.parse(JSON.parse(response.choices[0].message.tool_calls[0].function.arguments))
  } catch {
    return null
  }
}
