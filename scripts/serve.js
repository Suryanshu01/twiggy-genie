import { handle } from '../src/app.js'
import { serve, openDatabase } from './local.js'
import { assets } from './assets.js'
const files = await assets(),
  DB = openDatabase(process.env.DATABASE || 'twiggy.sqlite')
const port =
  (process.argv.includes('--port') && Number(process.argv[process.argv.indexOf('--port') + 1])) ||
  Number(process.env.PORT) ||
  3000
const env = {
  DB,
  STEP_MS: Math.max(1000, Number(process.env.STEP_MS) || 20000),
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  LLM_MODEL: process.env.LLM_MODEL,
  LLM_KEY: process.env.LLM_KEY,
  LLM_URL: process.env.LLM_URL,
}
serve((req) => handle(req, env, files)).listen(port, '0.0.0.0', () =>
  console.log('Twiggy Genie listening on port ' + port),
)
