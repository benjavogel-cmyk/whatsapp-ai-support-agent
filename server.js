'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { respond, business } = require('./bot');

const PORT = process.env.PORT || 4321;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

// Every handled conversation, so the demo can show a real log.
const conversations = new Map();

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) reject(new Error('payload too large'));
    });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function handleChat(req, res) {
  const { message, sessionId = 'demo' } = JSON.parse(await readBody(req));

  if (typeof message !== 'string' || !message.trim()) {
    return json(res, 400, { error: 'message is required' });
  }

  const history = conversations.get(sessionId) || [];
  const result = await respond(message.trim(), history);

  history.push({ role: 'user', text: message.trim() });
  history.push({ role: 'bot', text: result.reply });
  conversations.set(sessionId, history);

  json(res, 200, result);
}

/**
 * Twilio WhatsApp webhook. Point a Twilio sandbox number here (over a tunnel)
 * and the same engine answers on real WhatsApp — no code changes.
 */
async function handleTwilio(req, res) {
  const params = new URLSearchParams(await readBody(req));
  const from = params.get('From') || 'unknown';
  const body = params.get('Body') || '';

  const history = conversations.get(from) || [];
  const result = await respond(body.trim(), history);

  history.push({ role: 'user', text: body.trim() });
  history.push({ role: 'bot', text: result.reply });
  conversations.set(from, history);

  const escaped = result.reply.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escaped}</Message></Response>`;

  res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8' });
  res.end(twiml);
}

function serveStatic(req, res) {
  const requested = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const filePath = path.join(PUBLIC_DIR, path.normalize(requested));

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && req.url === '/api/chat') return await handleChat(req, res);
    if (req.method === 'POST' && req.url === '/webhook/twilio') return await handleTwilio(req, res);
    if (req.method === 'GET' && req.url === '/api/config') {
      return json(res, 200, { business, llm: Boolean(process.env.ANTHROPIC_API_KEY) });
    }
    if (req.method === 'GET') return serveStatic(req, res);
    res.writeHead(405).end('Method not allowed');
  } catch (err) {
    json(res, 500, { error: err.message });
  }
});

server.listen(PORT, () => {
  const mode = process.env.ANTHROPIC_API_KEY ? `Claude (${'claude-sonnet-5'})` : 'stored answers (no API key)';
  console.log(`${business.name} support bot → http://localhost:${PORT}`);
  console.log(`Generation mode: ${mode}`);
});
