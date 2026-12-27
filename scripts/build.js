import { build } from 'esbuild'
import { assets } from './assets.js'
const data = Object.fromEntries(
  Object.entries(await assets()).map(([key, [type, bytes]]) => [
    key,
    [type, Buffer.from(bytes).toString('base64')],
  ]),
)
const contents = `import {handle} from './src/app.js'
const files=${JSON.stringify(data)}
for(const a of Object.values(files))a[1]=Uint8Array.from(atob(a[1]),x=>x.charCodeAt(0))
export default {fetch(request,env){return handle(request,{DB:env.DB,SITE_GATEWAY:true,LLM_KEY:env.LLM_KEY,LLM_URL:env.LLM_URL,LLM_MODEL:env.LLM_MODEL},files)}}`
await build({
  stdin: { contents, resolveDir: process.cwd() },
  bundle: true,
  minify: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  outfile: 'dist/server/index.js',
  logLevel: 'info',
})
