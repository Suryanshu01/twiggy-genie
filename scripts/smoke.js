import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { pathToFileURL } from 'node:url'
// Only use this test with Twiggy's simulator. It creates a disposable user and a test order.
export async function smoke(base) {
  base = base.replace(/\/$/, '') + '/'
  const url = new URL(process.env.MCP_ROUTE || 'mcp', base)
  const response = await fetch(new URL('api/eval/token', base), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
  })
  assert.equal(response.status, 200, 'Token route returned ' + response.status)
  const { token } = await response.json()
  assert.ok(token)
  const client = new Client({ name: 'Twiggy acceptance client', version: '1.0.0' })
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { Authorization: 'Bearer ' + token } },
  })
  await client.connect(transport)
  try {
    const { tools } = await client.listTools()
    for (const t of tools) assert(t.inputSchema.type === 'object' && t.outputSchema?.type === 'object')
    const call = async (name, args = {}) => {
      const r = await client.callTool({ name, arguments: args })
      assert(!r.isError, name + ': ' + r.content[0].text.slice(0, 100))
      return r.structuredContent
    }
    const search = await call('search_restaurants', { cuisine: 'South Indian' })
    assert(search.restaurants.some((r) => r.id === 'R001'))
    const menu = await call('get_menu', { restaurant_id: 'R001' })
    assert(menu.dishes.some((d) => d.id === 'D0001'))
    assert((await client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0002' } })).isError)
    await call('add_to_cart', { dish_id: 'D0001', quantity: 1 })
    assert.equal((await call('view_cart')).total, 343)
    assert(
      (await client.callTool({ name: 'place_order', arguments: { confirmation_id: 'bogus' } })).isError,
    )
    const preview = await call('preview_order')
    const order = await call('place_order', { confirmation_id: preview.confirmation_id })
    assert(order.placed)
    const args = { order_id: order.order_id }
    assert.equal((await call('track_order', args)).total, 343)
    assert.equal((await call('cancel_order', args)).status, 'CANCELLED')
    return tools.map((t) => t.name)
  } finally {
    await client.close()
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('SDK round trip passed', await smoke(process.argv[2] || 'http://localhost:3000'))
}
