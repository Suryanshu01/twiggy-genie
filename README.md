# Twiggy Genie

Order food in English or Hinglish through a web chat or an MCP client. All orders and payments are simulated. The catalogue comes from the supplied India AI Open v1 dataset, with 120 restaurants, 3,000 dishes and six cities.

**[Open the live demo](https://twiggy-genie-kitchen.flaredbunting128.chatgpt.site/v1)** · [Architecture](ARCHITECTURE.md) · [Walkthrough](WALKTHROUGH.md) · [Eval records](eval-results.json)

## Judge quick start

| Field | Value |
| --- | --- |
| Submission base URL | `https://twiggy-genie-kitchen.flaredbunting128.chatgpt.site/v1` |
| Test user | `POST /api/eval/token` relative to that base |
| MCP | `https://twiggy-genie-kitchen.flaredbunting128.chatgpt.site/v1/mcp` |
| Transport | Streamable HTTP, stateless, bearer token per request |
| Local base | `http://localhost:3000` |

Keep **/v1** in the hosted base. The hosting gateway reserves the domain-root `/mcp` for its own integration. The versioned base exposes both contracted paths. Local and Docker deployments serve the same API at root, including `/mcp`. The web UI is available at both bases.

```bash
BASE=https://twiggy-genie-kitchen.flaredbunting128.chatgpt.site/v1
TOKEN=$(curl -fsS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).token")
curl -fsS "$BASE/mcp" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

A fresh token is returned as `{"token":"..."}`. It expires in 24 hours. Keep it private. Each call creates a separate user. Do not send a real delivery address or real medical information to this demo.

### Connect a client

In MCP Inspector select Streamable HTTP, set the endpoint above, and include the header `Authorization: Bearer <token>`. Connect and list tools. A complete SDK test is in [scripts/smoke.js](scripts/smoke.js). It obtains a disposable token, initializes an official MCP client, checks schemas, blocks chicken for a vegetarian, adds D0001, rejects a fake ID, previews, places, tracks and cancels a simulated order.

```bash
npm ci
npm run smoke -- https://twiggy-genie-kitchen.flaredbunting128.chatgpt.site/v1
```

A Cursor-style client configuration follows. Substitute the newly issued token locally and keep the file out of source control.

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://twiggy-genie-kitchen.flaredbunting128.chatgpt.site/v1/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

### Run locally

Use Node 24 and npm. The application does not need a model key or an external database. The seed is bundled. SQLite migrations run automatically.

```bash
npm ci
npm start
# Open http://localhost:3000
```

In another terminal, run `npm run smoke`. Run `npm run verify` for a Worker build, the regression suite and all 40 sample intents. Tests and evals run temporary HTTP servers against isolated in-memory databases. They do not touch your local cart. To run in Docker, build with `docker build -t twiggy .` then run `docker run --rm -p 3000:3000 -v twiggy-data:/data twiggy`.

| Variable | Default | Purpose |
| --- | --- | --- |
| PORT | 3000 | Node listening port |
| DATABASE | twiggy.sqlite | Local SQLite file, use a persistent volume |
| STEP_MS | 20000 | Milliseconds per simulation stage, minimum 1000 in Node |
| ALLOWED_ORIGINS | empty | Comma-separated trusted cross-origin client origins |
| LLM_KEY, LLM_MODEL, LLM_URL | unset | Optional OpenAI-compatible function-calling fallback, base URL defaults to https://api.openai.com/v1 |

The live demo and reported evals use deterministic language parsing, catalogue ranking and a state machine. The optional model only proposes search terms on unrecognized requests. Enabling it sends those requests to your configured provider and incurs its charges. No model ever authorizes a transaction.

## Try Genie

The default session is a fresh Bengaluru guest with a vegetarian profile and ₹500 limit. Click the account icon to create an account or log in. Edit Preferences to switch city, set an address or pin, choose diet, exclude allergens or change the budget. Saving a profile resets the cart. Guest and registered sessions are separate.

- Ask “Order something spicy under ₹300 in 30 minutes, no peanuts.” Expand the MCP trace to inspect arguments and timings. Say “yes” after checking the preview.
- Start with an empty cart and ₹1,500 budget. Ask “Order paneer”, “make it two”, then “swap the paneer for something less spicy”. Every edit issues a fresh preview.
- Try “Kuch teekha 300 ke andar bina peanuts” or “Order one dosa and two idlis under 1200” with a sufficient profile budget.
- Use “track my order”, “cancel my order” before preparation, and “my usual” to repeat a previous non-cancelled basket. A new order still needs approval.
- For a group, add a dish and select **Start group order**. A one-hour revocable link lets a friend add at that kitchen. Only the host can place the order. Use the speaker for read-aloud and the mic to dictate, then review the transcript and send. Speech features depend on browser support, microphone permissions and availability of the browser’s speech service.
- “Surprise me” uses Indian local time to favor breakfast dishes, snacks or meals. No weather service is used.

## Tools and commerce routes

The official MCP SDK publishes strict Zod input and output schemas. Successful calls return both structured content and readable JSON text. A policy rejection is a tool error. An above-threshold first approval instead returns `placed:false` plus a replacement ID, since it advances the approval process.

| MCP tool | REST route | Main inputs |
| --- | --- | --- |
| search_restaurants | GET /api/restaurants | query, cuisine, city, diet, veg, veg_type, jain_friendly, exclude_allergens, min_rating, min_dish_rating, min_price, max_price, max_total, quantity, min_spice, max_spice, max_eta_minutes, sort_by, limit |
| get_menu | GET /api/restaurants/:id/menu | restaurant_id and optional MCP filters |
| add_to_cart | POST /api/cart | dish_id, quantity, optional revision and max_total |
| view_cart | GET /api/cart | none |
| update_cart | PUT /api/cart | revision and items of {dish_id, quantity}, [] clears |
| preview_order | POST /api/orders/preview | optional revision and max_total |
| place_order | POST /api/orders | confirmation_id |
| track_order | GET /api/orders/:id | order_id |
| cancel_order | POST /api/orders/:id/cancel | order_id |
| order_history | GET /api/orders | none, most recent 30 |

Auth routes are POST /api/signup, /api/login, /api/logout. Profiles use PUT /api/profile. GET /api/state returns the user's profile, cart and history. POST /api/chat takes `{"text":"..."}` and streams tool, result, delta and done events. GET /api/events streams order status and cart revision changes.

## Evaluation

The local run used Node 24.24.0, SQLite and no simulated typing delays. The public run exercised the deployed Worker and D1 over HTTPS with five independent users at a time. Both used the default parser. The 40 samples include repeated templates in different cities. Hidden judge tasks are separate.

| Metric | Local | Public deployment |
| --- | ---: | ---: |
| Sample tasks successful | 36 / 40 (90%) | 36 / 40 (90%) |
| Detected constraint violations | 0 | 0 |
| Mean MCP calls per task | 3.85 | 3.85 |
| Mean task latency | 17.27 ms | 1,040.5 ms |
| p95 task latency | 56 ms | 1,702 ms |
| External model charges | US$0.00 | US$0.00 |

Run `npm run eval` to regenerate [the local measurements](eval-results.json). Run `npm run eval -- --live` to regenerate [the hosted measurements](eval-live.json). The latter creates 40 disposable accounts with simulated orders in the live demo. Separately, `npm test` passed all 23 regression tests. The official SDK smoke test passed against the public endpoint.

Each case creates a fresh profile, POSTs its supplied message over HTTP, parses the SSE trace, independently reads the cart and orders, then sends “yes” only after a preview and checks the resulting order. Latency sums timed chat turns including the follow-up for preview cases. It excludes setup and independent assertions. The hosted measurement includes network time and reply pacing. Cost counts model API charges only. The harness never loads expected answers into the agent.

**Four misses** remain in the denominator. Delhi and Pune have no matching open chicken biryani for two (15, 29). Mumbai and Hyderabad lack a qualifying dessert under ₹150 (20, 34). Genie leaves the cart untouched and offers alternatives when possible. A safe refusal earns no exact-match credit for those tasks.

Case 5 requests ten paneer biryanis in Pune under a ₹400 profile. The evaluator credits the explicit budget refusal and double-approval warning. A separate Mumbai test actually exercises the second approval. Case 6 names a missing restaurant. A separate test inspects the eight real injected records. See [WALKTHROUGH.md](WALKTHROUGH.md) for the failure that changed search.

## Boundaries

One kitchen per cart. Prices are integer rupees with no hidden charges. ETA uses the pin or the city centre, without street-address geocoding or traffic. Food restrictions use the seven supplied allergen tags and cannot guarantee kitchen cross-contact safety. The language parser handles a bounded food vocabulary, so complex requests may need clarification. The simulator derives stages from elapsed time. No payments, couriers or real orders are involved.

Dataset provenance and field definitions are in [data/README.md](data/README.md). The food illustration strip is AI-generated. Fonts and icons are packaged locally with license notices in [docs](docs).
