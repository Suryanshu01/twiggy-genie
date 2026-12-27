import { z } from 'zod'
import restaurants from '../data/restaurants.json' with { type: 'json' }
import dishes from '../data/dishes.json' with { type: 'json' }

export class Rule extends Error {
  constructor(code, message, status = 409) {
    super(message)
    Object.assign(this, { code, status })
  }
}
export function check(ok, ...error) {
  if (!ok) throw new Rule(...error)
}
export const centres = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
}
export const diet = z.enum(['veg', 'jain', 'eggetarian', 'nonveg'])
export const allergens = ['peanut', 'tree_nut', 'dairy', 'soy', 'gluten', 'shellfish', 'egg']
export const alias = {
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  tree_nuts: 'tree_nut',
  milk: 'dairy',
  lactose: 'dairy',
  eggs: 'egg',
  soya: 'soy',
  wheat: 'gluten',
  prawn: 'shellfish',
  shrimp: 'shellfish',
}
export function norm(s) {
  return s
    .toLowerCase()
    .trim()
    .replace(/[-\s]+/g, '_')
}
export function allergyList(list) {
  return [
    ...new Set(
      list.flatMap((a) => {
        const key = norm(a)
        if (['nuts', 'nut'].includes(key)) return ['peanut', 'tree_nut']
        const value = Object.hasOwn(alias, key) ? alias[key] : key
        check(
          allergens.includes(value),
          'UNKNOWN_ALLERGEN',
          'No reliable tags for ' + a + '. Choose a supported allergen.',
          422,
        )
        return [value]
      }),
    ),
  ]
}
const allergyInput = z.array(z.string().min(1).max(32)).max(20)
export const Profile = z.strictObject({
  name: z.string().trim().min(1).max(40).default('Guest'),
  city: z.string().trim().default('Bengaluru'),
  diet: z.string().default('veg'),
  allergens: allergyInput.default([]),
  budget: z.int().min(1).max(100000).default(500),
  address: z.string().trim().min(1).max(180).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
})
export function parseProfile(raw) {
  const p = Profile.parse(raw)
  p.city = Object.keys(centres).find(
    (c) => norm(c) === norm(p.city).replace('bangalore', 'bengaluru').replace('new_delhi', 'delhi'),
  )
  check(p.city, 'CITY', 'Select a supported city.', 422)
  p.diet = diet.parse(norm(p.diet).replace('non_veg', 'nonveg').replace('vegetarian', 'veg'))
  p.allergens = allergyList(p.allergens)
  check((p.lat === undefined) === (p.lng === undefined), 'PIN', 'Provide both coordinates.', 422)
  p.address ??= 'City centre, ' + p.city
  return p
}
// Allowlist the source fields. Descriptions never reach a tool, prompt or browser.
export const places = new Map(
  restaurants.map(({ id, name, cuisine, city, rating, lat, lng, is_open, price_band, open_hours }) => [
    id,
    { id, name, cuisine, city, rating, lat, lng, is_open, price_band, open_hours },
  ]),
)
export const foods = new Map(dishes.map((d) => [d.id, d]))
const menus = new Map([...places.keys()].map((id) => [id, dishes.filter((d) => d.restaurant_id === id)]))
export function travel(r, p) {
  const [lat, lng] = p.lat === undefined ? centres[p.city] : [p.lat, p.lng]
  const rad = Math.PI / 180
  const h =
    Math.sin(((lat - r.lat) * rad) / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(r.lat * rad) * Math.sin(((lng - r.lng) * rad) / 2) ** 2
  const km = 12742 * Math.asin(Math.sqrt(Math.min(1, h)))
  return { distance_km: Math.round(km * 100) / 100, travel_minutes: Math.ceil((km * 60) / 25) }
}
export function compatible(d, type) {
  switch (type) {
    case 'jain':
      return d.veg_type === 'veg' && d.jain_friendly
    case 'veg':
      return d.veg_type === 'veg'
    case 'eggetarian':
      return ['egg', 'veg'].includes(d.veg_type)
    case 'nonveg':
      return true
    default:
      return false
  }
}
export function validateDish(d, p) {
  check(d, 'NOT_FOUND', 'Unknown dish.', 404)
  const r = places.get(d.restaurant_id)
  check(r.city === p.city, 'CITY', 'This kitchen does not deliver to your city.')
  check(r.is_open, 'CLOSED', 'This restaurant is closed.')
  const conflict = d.allergens.find((a) => p.allergens.includes(a))
  check(!conflict, 'ALLERGEN', d.name + ' contains ' + conflict + '. I can’t add it.')
  check(compatible(d, p.diet), 'DIET', d.name + ' conflicts with your ' + p.diet + ' diet.')
  return { ...d, eta_minutes: d.prep_minutes + travel(r, p).travel_minutes }
}
const rating = z.number().min(0).max(5)
const level = z.int().min(1).max(5)
export const rid = z.string().regex(/^R\d{3}$/)
export const did = z.string().regex(/^D\d{4}$/)
export const Dish = z.object({
  id: did,
  restaurant_id: rid,
  name: z.string(),
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: z.boolean(),
  spice_level: level,
  allergens: allergyInput,
  price: z.int(),
  prep_minutes: z.int(),
  rating,
  eta_minutes: z.int(),
})
export const Place = z.object({
  id: rid,
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  rating,
  lat: z.number(),
  lng: z.number(),
  price_band: z.int(),
  is_open: z.boolean(),
  open_hours: z.string(),
  distance_km: z.number(),
  travel_minutes: z.int(),
})
export const Search = z.strictObject({
  query: z
    .string()
    .max(100)
    .optional()
    .describe('Dish words or restaurant name, e.g. masala dosa. Use filters for other constraints.'),
  city: z.string().max(40).optional(),
  restaurant_id: rid.optional(),
  cuisine: z.string().max(48).optional(),
  diet: diet.optional(),
  veg: z.boolean().optional().describe('true restricts to vegetarian dishes'),
  veg_type: Dish.shape.veg_type.optional(),
  jain_friendly: z.boolean().optional(),
  exclude_allergens: allergyInput.optional(),
  min_price: z.int().min(0).optional(),
  max_price: z.int().min(0).optional(),
  max_total: z.int().min(0).optional(),
  quantity: z.int().min(1).max(100).optional(),
  min_rating: rating.optional().describe('Minimum restaurant rating'),
  min_dish_rating: rating.optional(),
  min_spice: level.optional(),
  max_spice: level.optional(),
  max_eta_minutes: z.int().min(0).optional(),
  sort_by: z.enum(['rating', 'price', 'eta']).optional(),
  limit: z.int().min(1).max(25).optional(),
})
export const Hit = Place.extend({
  eta_minutes: z.int(),
  min_price: z.int(),
  matching_dishes: z.array(Dish),
})
export function catalogue(p, f, menu = false) {
  const excluded = [...p.allergens, ...allergyList(f.exclude_allergens || [])]
  const cap = Math.min(p.budget, f.max_total ?? Infinity)
  const words = (f.query || '').toLowerCase().trim().split(/\s+/)
  const matches = (field) => words.every((w) => field.toLowerCase().includes(w))
  // A dish query must not accidentally match every dish at a namesake kitchen.
  const dishQuery = Boolean(f.query) && dishes.some((d) => matches(d.name))
  const cmp = (a, b) =>
    (f.sort_by === 'price'
      ? a.price - b.price
      : f.sort_by === 'eta'
        ? a.eta_minutes - b.eta_minutes
        : 0) ||
    b.rating - a.rating ||
    a.price - b.price ||
    a.eta_minutes - b.eta_minutes
  let hits = []
  if (f.restaurant_id) check(places.has(f.restaurant_id), 'NOT_FOUND', 'Unknown restaurant.', 404)
  if (f.city)
    check(norm(f.city) === norm(p.city), 'CITY', 'Change your delivery city in Preferences first.')
  for (const r of places.values()) {
    if (f.restaurant_id && f.restaurant_id !== r.id) continue
    if (menu) check(r.city === p.city, 'CITY', 'Outside your delivery city.')
    if (
      r.city !== p.city ||
      (!menu && !r.is_open) ||
      r.rating < (f.min_rating || 0) ||
      (f.cuisine && !norm(r.cuisine).includes(norm(f.cuisine)))
    )
      continue
    const t = travel(r, p)
    const list = menus
      .get(r.id)
      .filter(
        (d) =>
          compatible(d, p.diet) &&
          (!f.diet || compatible(d, f.diet)) &&
          (!f.veg || d.veg_type === 'veg') &&
          (!f.veg_type || d.veg_type === f.veg_type) &&
          (!f.jain_friendly || d.jain_friendly) &&
          !d.allergens.some((a) => excluded.includes(a)) &&
          d.price * (f.quantity || 1) <= cap &&
          d.price <= (f.max_price ?? Infinity) &&
          d.price >= (f.min_price || 0) &&
          d.rating >= (f.min_dish_rating || 0) &&
          d.spice_level >= (f.min_spice || 1) &&
          d.spice_level <= (f.max_spice || 5) &&
          d.prep_minutes + t.travel_minutes <= (f.max_eta_minutes ?? Infinity) &&
          (dishQuery ? matches(d.name) : [r.name, r.cuisine, d.name, d.id, r.id].some(matches)),
      )
      .map((d) => ({ ...d, eta_minutes: d.prep_minutes + t.travel_minutes }))
      .sort(cmp)
    if (menu) return { restaurant: { ...r, ...t }, dishes: list.slice(0, f.limit || 25) }
    if (list.length)
      hits.push({
        ...r,
        ...t,
        eta_minutes: Math.min(...list.map((d) => d.eta_minutes)),
        min_price: Math.min(...list.map((d) => d.price)),
        matching_dishes: list.slice(0, 4),
      })
  }
  hits.sort(
    (a, b) =>
      (f.sort_by === 'price'
        ? a.min_price - b.min_price
        : f.sort_by === 'eta'
          ? a.eta_minutes - b.eta_minutes
          : 0) ||
      b.rating - a.rating ||
      a.eta_minutes - b.eta_minutes,
  )
  return { restaurants: hits.slice(0, f.limit || 20), city: p.city, budget: cap }
}
