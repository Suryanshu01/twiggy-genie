import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import http from 'node:http'
import { Readable } from 'node:stream'
export function openDatabase(path = ':memory:') {
  const db = new DatabaseSync(path)
  db.exec(
    'PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY)',
  )
  for (const file of readdirSync('drizzle')
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    if (!db.prepare('SELECT 1 FROM migrations WHERE name=?').get(file)) {
      db.exec('BEGIN IMMEDIATE;' + readFileSync('drizzle/' + file, 'utf8'))
      db.prepare('INSERT INTO migrations VALUES(?)').run(file)
      db.exec('COMMIT')
    }
  }
  return {
    close: () => db.close(),
    prepare: (sql) => ({
      bind: (...args) => {
        const st = db.prepare(sql)
        return {
          first: () => st.get(...args),
          all: () => ({ results: st.all(...args) }),
          run: () => ({ meta: st.run(...args) }),
        }
      },
    }),
    batch(statements) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const results = statements.map((s) => s.run())
        db.exec('COMMIT')
        return results
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  }
}
export function serve(handler) {
  return http.createServer(async (req, res) => {
    try {
      const abort = new AbortController()
      res.on('close', () => abort.abort())
      let chunks = [],
        size = 0
      for await (const chunk of req) {
        if ((size += chunk.length) > 65536) {
          res.writeHead(413).end()
          return
        }
        chunks.push(chunk)
      }
      const request = new Request('http://' + req.headers.host + req.url, {
        method: req.method,
        headers: req.headers,
        signal: abort.signal,
        body: size ? Buffer.concat(chunks) : undefined,
      })
      const response = await handler(request)
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()))
      if (response.body)
        Readable.fromWeb(response.body)
          .on('error', () => res.destroy())
          .pipe(res)
      else res.end()
    } catch (e) {
      console.error(e.message)
      res.writeHead(500).end()
    }
  })
}
