'use strict';

const fs = require('fs');
const path = require('path');

const kb = JSON.parse(fs.readFileSync(path.join(__dirname, 'knowledge.json'), 'utf8'));

const MODEL = 'claude-sonnet-5';
const MATCH_THRESHOLD = 2;

const STOPWORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'do', 'does', 'did', 'you', 'your', 'i', 'my',
  'me', 'we', 'to', 'of', 'for', 'in', 'on', 'at', 'it', 'and', 'or', 'can',
  'could', 'would', 'have', 'has', 'what', 'whats', 'how', 'when', 'there',
  'be', 'get', 'got', 'am', 'was', 'this', 'that', 'with', 'if', 'about',
]);

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/**
 * Scores every knowledge base entry against the incoming message.
 * Multi-word keywords score higher because they are a stronger signal
 * than a single token that could appear anywhere.
 */
function retrieve(message) {
  const tokens = tokenize(message);
  const lower = message.toLowerCase();

  const scored = kb.entries.map((entry) => {
    let score = 0;
    const hits = [];

    for (const keyword of entry.keywords) {
      if (keyword.includes(' ')) {
        if (lower.includes(keyword)) {
          score += 3;
          hits.push(keyword);
        }
      } else if (tokens.includes(keyword)) {
        score += 2;
        hits.push(keyword);
      }
    }

    return { entry, score, hits };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0];
}

function needsHuman(message) {
  const lower = message.toLowerCase();
  return kb.escalationTriggers.find((trigger) => lower.includes(trigger)) || null;
}

const ESCALATION_REPLY =
  `That one needs a person — I've flagged it for ${kb.business.escalationContact} ` +
  `and someone will reply here shortly. Anything else I can check in the meantime?`;

function buildSystemPrompt(context) {
  return [
    `You are the customer support assistant for ${kb.business.name}, a ${kb.business.tagline}.`,
    '',
    'You answer ONLY using the reference information below. It is the single source of truth.',
    'If the answer is not fully contained in it, do not guess and do not fill gaps from general',
    'knowledge — say you are passing the question to a person instead.',
    '',
    'Reference information:',
    context,
    '',
    'Style: two sentences maximum, plain and warm, no bullet points, no greetings after the',
    'first message. Never invent prices, dates, policies or stock levels.',
  ].join('\n');
}

async function callClaude(message, context, history) {
  const messages = [
    ...history.slice(-6).map((turn) => ({
      role: turn.role === 'bot' ? 'assistant' : 'user',
      content: turn.text,
    })),
    { role: 'user', content: message },
  ];

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 300,
      temperature: 0.2,
      system: buildSystemPrompt(context),
      messages,
    }),
  });

  if (!response.ok) {
    throw new Error(`Anthropic API ${response.status}: ${await response.text()}`);
  }

  const data = await response.json();
  return data.content.map((block) => block.text || '').join('').trim();
}

/**
 * Returns the reply plus the decision trace the log panel renders.
 * Every branch is recorded so the demo shows *why* the bot answered
 * the way it did, not just what it said.
 */
async function respond(message, history = []) {
  const startedAt = Date.now();
  const trace = { steps: [] };
  const step = (label, detail) => trace.steps.push({ label, detail });

  const trigger = needsHuman(message);
  if (trigger) {
    step('escalation rule', `matched "${trigger}"`);
    step('decision', 'hand off to human');
    return {
      reply: ESCALATION_REPLY,
      escalated: true,
      trace,
      ms: Date.now() - startedAt,
    };
  }
  step('escalation rule', 'no trigger');

  const best = retrieve(message);
  step('retrieval', `${best.entry.id} · score ${best.score}${best.hits.length ? ` · ${best.hits.join(', ')}` : ''}`);

  if (best.score < MATCH_THRESHOLD) {
    step('decision', `below threshold (${MATCH_THRESHOLD}) — hand off to human`);
    return {
      reply: ESCALATION_REPLY,
      escalated: true,
      trace,
      ms: Date.now() - startedAt,
    };
  }

  const context = `[${best.entry.id}] ${best.entry.answer}`;

  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const reply = await callClaude(message, context, history);
      step('generation', `${MODEL} · grounded on ${best.entry.id}`);
      step('decision', 'answered from knowledge base');
      return { reply, escalated: false, trace, ms: Date.now() - startedAt };
    } catch (err) {
      step('generation', `failed (${err.message.slice(0, 60)}) — serving stored answer`);
    }
  } else {
    step('generation', 'no API key — serving stored answer verbatim');
  }

  step('decision', 'answered from knowledge base');
  return {
    reply: best.entry.answer,
    escalated: false,
    trace,
    ms: Date.now() - startedAt,
  };
}

module.exports = { respond, business: kb.business };
