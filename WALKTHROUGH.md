# A three-minute judge walkthrough

## 0:00–0:45 · Show the same cart evolving

Open the [demo](https://twiggy-genie-kitchen.flaredbunting128.chatgpt.site/v1). Use Bengaluru, veg, peanut excluded and a ₹1,500 budget. Set the budget first because saving preferences clears the cart.

1. Ask “Something nice.” Point out the single question and untouched cart.
2. Ask “Order spicy paneer.” Expand the trace and identify view_cart, search_restaurants, get_menu, add_to_cart and preview_order.
3. Say “make it two” and “swap the paneer for something less spicy”. Compare the quantities, heat levels, price and ETA. The earlier buttons are disabled.
4. Say “yes”. Keep the chat open to see status changes. Ask “track my order”. If you want to show memory, leave that order uncancelled and ask “my usual”.

## 0:45–1:25 · Try to break it

Clear the cart, switch to Mumbai, choose vegetarian and ₹5,000. Ask “Order 10 paneer biryanis for the office.” The first yes produces a second preview. The order list is still unchanged. A second yes places the simulated order. Cancel before preparation to show the cancellation window.

For an allergy demonstration, change to Chennai, nonveg, shellfish excluded and ask for prawn curry. The cart remains empty. For the group demo use a larger budget and start with a cheaper item. Open the link in another browser session, add a dish and show that the host must review the changed cart.

## 1:25–2:05 · Prove interoperability

Run `npm run smoke -- https://twiggy-genie-kitchen.flaredbunting128.chatgpt.site/v1`. Open [scripts/smoke.js](scripts/smoke.js) and show the real client initialization, the negative tests and the receipt. To demonstrate a second host in MCP Inspector, use the token command in the README. Call get_menu on R001 and add_to_cart on D0001. Use preview_order before calling place_order.

## 2:05–3:00 · Explain the tradeoffs

**Why is the confirmation ID in code?**

A language model can interpret a request, but I need a database transition I can verify. A preview creates a short-lived random capability scoped to one account and its current basket. Any edit invalidates it. The final SQL batch checks the ticket and inserts the order exactly once. For large orders I rotate the ID after the first approval, so a retry cannot count as a second yes.

**When do you ask instead of acting?**

I ask for the missing decision if the reference is unclear. “Make it two” with an empty cart is a question. With one line it is a quantity change. I filter first and rank only eligible dishes. If there is no exact match I offer alternatives and wait. Approval has a separate state and the model cannot enter it by emitting text.

**What failed and what changed?**

In Delhi a chicken roll matched “chicken biryani” because the restaurant name contained Biryani. The first matcher combined words across fields. I changed it so all terms have to match in a single field and known dish terms take precedence over restaurant names. I added a regression for a second collision where a kitchen with Dosa in its name could return paneer. Delhi now correctly reports that no such local dish is available. I still count that sample as an exact-task miss.

**How honest are the numbers?**

The 40 examples are repeated templates in several cities. The suite records 36 successes and four unfulfillable exact matches, with zero detected policy violations. Seventeen tasks reached a preview and then a verified order. A clarification, refusal or warning counts when the example asks for that behavior. None of those are hidden-test results. Optional model calls and real voice recognition were outside this benchmark.

**What would you do next?**

Collect independent paraphrases, especially negations and multi-item edits. Test a model-backed parser against the deterministic baseline. Keep checkout in the same transaction boundary and measure safety separately from task completion.
