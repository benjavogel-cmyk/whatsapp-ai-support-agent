# AI Customer Support Agent

A customer support agent for WhatsApp that answers **only** from a knowledge base
you control, and hands off to a human the moment it can't.

Node 18+, zero dependencies, runs in one command.

![The agent answering two questions from the knowledge base and escalating a refund request, with the decision trace for each](docs/screenshot.png)

## The problem it solves

Most support bots fail the same way: asked something outside their data, they
invent an answer. A bot that quotes a price you never set, or a return policy
that doesn't exist, costs more than no bot at all.

This one can't do that — and it shows you why on every single message.

## Why it doesn't hallucinate

Three gates, in order:

1. **Escalation rules** — messages containing `refund`, `complaint`, `legal`,
   `manager` and similar never reach the model. They go straight to a human.
2. **Retrieval threshold** — the message is scored against the knowledge base.
   Below the threshold, the bot escalates instead of guessing. Ask it the
   capital of France and it hands you to a person.
3. **Grounded generation** — when a match is found, the model receives that
   single entry as its only source, with instructions to escalate rather than
   fill gaps from general knowledge.

The result is a bot that quotes your prices and policies, or says nothing.

## The decision trace

This is the part most chatbot demos hide. For every incoming message the agent
log shows which knowledge base entry was retrieved, what it scored, whether the
answer was generated or served verbatim, and why it chose to escalate.

You can audit any answer the bot ever gave, which is what makes it safe to put
in front of customers.

## Run it

```bash
npm start
# → http://localhost:4321
```

No install step, no build step, no dependencies. Node 18+.

Set an API key for natural phrasing:

```bash
export ANTHROPIC_API_KEY=sk-ant-...
npm start
```

Without a key the engine serves the stored answers verbatim — every gate still
works, the replies are just not rephrased.

## Real WhatsApp

The same engine is exposed as a Twilio-compatible webhook at
`POST /webhook/twilio`. Point a Twilio WhatsApp sandbox number at it over a
tunnel and it answers on real WhatsApp with no code changes:

```bash
npm start
ngrok http 4321
# Twilio sandbox → "When a message comes in" → https://<id>.ngrok.io/webhook/twilio
```

Conversation history is kept per sender, so context carries across messages.

## Adapting it to a business

The demo is configured as a fictional bike shop. Everything a real business
needs to change lives in `knowledge.json`:

- `business` — name and who escalations go to
- `escalationTriggers` — words that always route to a human
- `entries` — one object per topic, with `keywords` and the exact `answer`

Adding a topic is one object. No prompt engineering, no retraining, which is
what makes it maintainable by a non-technical team after handover.

## Files

| File | Role |
|---|---|
| `bot.js` | Retrieval, escalation rules, grounded generation, decision trace |
| `server.js` | HTTP server, chat API, Twilio webhook |
| `knowledge.json` | The business's knowledge base |
| `public/index.html` | Chat UI and live agent log |

## License

MIT
