# How Twiggy Genie makes an order

The same commerce functions serve REST, the assistant and external MCP clients. Node uses SQLite for offline development and Docker. The deployed Worker uses D1. The app has no queue or long-running scheduler.

```mermaid
flowchart TD
    UI["Web chat"] -->|POST /api/chat| Agent["Dialogue state and ranking"]
    UI -->|Profile and cart controls| API["Authenticated REST routes"]
    Agent -->|JSON-RPC tools/call| MCP["MCP SDK and strict schemas"]
    External["External assistant"] -->|Streamable HTTP| MCP
    MCP --> Commerce["Commerce policies and transitions"]
    API --> Commerce
    Commerce --> Catalog["Indexed read-only catalogue"]
    Commerce --> DB["SQLite or D1"]
    DB --> Events["Clock and SSE observer"]
    Events --> UI
```

## Boundaries and identities

- [src/app.js](src/app.js) routes requests and checks origins. A disposable test token lasts 24 hours. Registered sessions last seven days. Browser sessions use an HttpOnly SameSite cookie and Secure on HTTPS. The public MCP contract requires a bearer on every call. Logout removes the session digest.
- [src/store.js](src/store.js) creates random bearer credentials and stores SHA-256 digests. Passwords have a per-account random salt. Six serial WebCrypto PBKDF2-SHA256 rounds use distinct salt suffixes and 100,000 iterations each to stay within edge invocation limits. Password verification compares the fixed-length results without an early mismatch exit.
- The hosted gateway reserves its unversioned MCP path for the built-in signed-in integration. Only that reserved Worker route accepts the gateway principal, mapped to a separate account without copying email or name. The versioned bearer endpoint and Node deployments ignore those headers.
- The data model in [db/schema.js](db/schema.js) has accounts, sessions and orders. Cart lines and profile are small JSON aggregates on the account. Orders store a receipt snapshot and indexed owner and time fields. Queries scope records to the authenticated principal. No tool accepts a user ID, a price, an address override or a policy override.
- The optional shared link contains an unguessable secret in a URL fragment. The server stores a digest, expiry and owner. The visitor sees only a filtered menu and cart, can add items under the host’s limits and cannot fetch the address, preview or order. The UI reminds friends to check their own allergens. Sharing expires in an hour and is revoked on profile change, checkout or manual closure.

## Catalogue and safety

[src/catalog.js](src/catalog.js) indexes the exact source IDs. The service selects structured restaurant fields on import. Free-form descriptions are absent from model context, ranking and responses. Editing an injection string has no effect on the list of fields. The agent never receives a database handle through a model tool.

A dish qualifies only when its restaurant is open in the delivery city and the same dish passes every filter. Closed kitchens remain inspectable through get_menu with is_open=false. The supplied is_open flag is authoritative. Jain means vegetarian plus jain_friendly. Eggetarian includes egg and veg. Nonveg permits all diet types. The profile and additional restrictions intersect. Unknown profile allergens fail validation.

For a restaurant at great-circle distance d kilometres from the delivery pin, travel time is ceil(60 × d / 25) minutes. The assumed speed is 25 km/h and Earth radius is 6,371 km. Dish ETA adds prep time. A basket uses the longest prep time because items share one kitchen and travel together. The restaurant summary shows the minimum eligible ETA and minimum eligible price, which may belong to different eligible dishes. Each matching dish has its own values.

## How Genie decides

[src/language.js](src/language.js) extracts quantity, food terms, diet, exclusions, price, time and spice. [src/genie.js](src/genie.js) interprets follow-ups against the cart revision. The agent requests one missing detail on ambiguous input. If browsing, it offers up to three distinct choices. If an exact item is unavailable, it leaves the cart untouched. Only an identified request causes an addition or atomic replacement. A multi-item request intersects possible kitchens before changing anything.

The default uses deterministic extraction and ranking, with no model dependency. When configured, the only LLM function is describe_food, a limited schema for search hints. It cannot return arbitrary tool calls, a yes, an address, a price override or a confirmation. Human approval is parsed independently.

[src/mcp.js](src/mcp.js) creates an official SDK server and a stateless Web Standards transport for each request. Genie uses an in-process HTTP Request to that same transport with the user's credential, avoiding an outbound call back into the Worker. Traces reveal arguments, result summaries and timings, excluding confirmation IDs. External clients perform normal MCP initialization. The smoke script validates the protocol over a real socket.

## Checkout and concurrency

```mermaid
flowchart TD
    Cart["Nonempty verified cart"] --> Preview["Preview with fresh ticket"]
    Preview -->|Explicit yes| Check["Check user, expiry, revision and rules"]
    Check -->|Up to ₹2,000| Commit["Insert order and clear cart"]
    Check -->|Above ₹2,000| Again["Rotate ticket and show total again"]
    Again -->|Second yes with fresh ID| Recheck["Revalidate order"]
    Recheck --> Commit
    Preview -->|Expired or edited| Reject["Require a new preview"]
    Again -->|Expired or edited| Reject
```

[src/commerce.js](src/commerce.js) is the transaction boundary. A preview stores a digest, phase and expiry on the owning account for three minutes. It replaces older tickets. Every cart mutation compares the revision in its UPDATE and erases the ticket. A profile edit also resets the cart and conversation. When a group member adds an item, the owner must preview again.

At placement the service rehydrates every line from the catalogue and checks diet, allergens, availability and price again. Above ₹2,000 the first successful transition replaces the ticket and returns placed=false. Using the original ticket twice fails. The final batch conditionally inserts one order using the current ticket, phase, expiry and revision, followed by a guarded reset. D1 batches are atomic. The local adapter uses BEGIN IMMEDIATE with rollback. A concurrent second request cannot create another order from the same approval.

Genie consumes the pending dialogue slot before it acts. An unrelated turn cannot accidentally reuse an earlier yes. Third-party clients are responsible for presenting the preview and waiting for consent. A bearer plus the right confirmation ID proves the protocol transition. It cannot prove what a third-party UI actually displayed.

## Delivery and operations

Status is a projection of placed time, current time and a configurable stage duration. The stages are PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED. Cancellation can win only before preparation. SSE emits changed orders and cart revisions and periodically reconnects. A restart preserves elapsed progress.

For real production use, replace process-local rate limits with a shared limiter, expire old guest data with a retention job, add identity recovery and verification, use a payment provider with idempotency keys, and replace simulated availability and routing. The demo has no payment credentials and no delivery side effects.
