import { serve, openDatabase } from '../scripts/local.js'
import { handle } from '../src/app.js'
import { once } from 'node:events'
export async function harness(ms = 20000) {
  const DB = openDatabase()
  const server = serve((req) => handle(req, { DB, STEP_MS: ms, FAST: true }, {}))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  return {
    ...httpClient(url),
    DB,
    close() {
      server.closeAllConnections()
      server.close()
      DB.close()
    },
  }
}

export function httpClient(url) {
  async function send(path, token, body, method) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
    if (token) headers.Authorization = 'Bearer ' + token
    return fetch(url + path, {
      method: method || (body ? 'POST' : 'GET'),
      headers,
      body: body ? JSON.stringify(body) : undefined,
    })
  }
  async function api(...args) {
    const r = await send(...args)
    const value = await r.json()
    if (!r.ok) throw Error(JSON.stringify(value))
    return value
  }
  const fresh = async (profile = {}) => (await api('/api/eval/token', null, profile)).token
  async function rpc(token, name, args = {}) {
    const v = await api('/mcp', token, {
      id: 1,
      jsonrpc: '2.0',
      method: 'tools/call',
      params: { name, arguments: args },
    })
    if (v.result?.isError || !v.result?.structuredContent)
      throw Error(v.result?.content[0].text || JSON.stringify(v))
    return v.result.structuredContent
  }
  async function chat(token, text) {
    const response = await send('/api/chat', token, { text })
    if (!response.ok) throw Error(await response.text())
    const events = (await response.text())
      .trim()
      .split('\n\n')
      .map((e) => ({ event: e.split('\n')[0].slice(7), data: JSON.parse(e.split('\n')[1].slice(6)) }))
    const calls = events.filter((e) => e.event === 'tool').map((e) => e.data.name)
    const final = events.at(-1)
    return { ...final.data, kind: final.data.kind ?? final.event, calls }
  }
  return { send, api, chat, fresh, rpc, url }
}
