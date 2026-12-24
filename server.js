const http = require('node:http'), fs = require('node:fs'), crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const { APP_PASSWORD, ANTHROPIC_API_KEY, MODEL = 'claude-sonnet-5-6', PORT = 3000 } = process.env;
if (!APP_PASSWORD) throw new Error('Set APP_PASSWORD');

const db = new DatabaseSync(process.env.DB_FILE || 'flashcards.db');
db.exec('CREATE TABLE IF NOT EXISTS decks (id TEXT PRIMARY KEY, data TEXT NOT NULL)');

// Makes the page use this server for AI and storage
const shim = `<script>window.claude={use:async n=>{
const call=async(url,method='GET',body)=>{const r=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:body&&JSON.stringify(body)});if(!r.ok)throw new Error(r.status);return r.json()};
if(n==='sample')return{json:async prompt=>call('/api/generate','POST',{prompt})};
if(n==='user')return{id:async()=>'me'};
return{collection:()=>({get:async()=>({metadata:{fromCache:false},docs:(await call('/api/decks')).map(d=>({id:d.id,data:()=>d.data}))}),
doc:id=>({set:v=>call('/api/decks/'+id,'PUT',v),delete:()=>call('/api/decks/'+id,'DELETE')})})}}};</script>`;

const hash = s => crypto.createHash('sha256').update(s).digest();
const allowed = req => {
  const [, b64 = ''] = (req.headers.authorization || '').split(' ');
  const pass = Buffer.from(b64, 'base64').toString().split(':').slice(1).join(':');
  return crypto.timingSafeEqual(hash(pass), hash(APP_PASSWORD));
};
const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};
async function readJson(req) {
  let s = '';
  for await (const chunk of req) {
    s += chunk;
    if (s.length > 1e6) throw new Error('Too large');
  }
  return JSON.parse(s);
}
async function generate(prompt) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: MODEL, max_tokens: 8000, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!r.ok) throw new Error(`AI request failed: ${r.status} ${await r.text()}`);
  const text = (await r.json()).content.filter(b => b.type === 'text').map(b => b.text).join('');
  return JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
}

http.createServer(async (req, res) => {
  try {
    if (!allowed(req)) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Flashcards"' });
      return res.end('Password needed');
    }
    const { method, url } = req;
    if ((method === 'POST' || method === 'PUT') && req.headers['content-type'] !== 'application/json')
      return send(res, 415, { error: 'JSON only' });
    if (method === 'GET' && url === '/') {
      const page = fs.readFileSync(__dirname + '/public/index.html', 'utf8');
      return send(res, 200, page.replace('<head>', () => '<head>' + shim), 'text/html; charset=utf-8');
    }
    if (method === 'POST' && url === '/api/generate')
      return send(res, 200, await generate((await readJson(req)).prompt));
    if (method === 'GET' && url === '/api/decks')
      return send(res, 200, db.prepare('SELECT id, data FROM decks').all().map(d => ({ id: d.id, data: JSON.parse(d.data) })));
    const id = url.match(/^\/api\/decks\/(\d+)$/)?.[1];
    if (id && method === 'PUT') {
      db.prepare('INSERT OR REPLACE INTO decks VALUES (?, ?)').run(id, JSON.stringify(await readJson(req)));
      return send(res, 200, { ok: true });
    }
    if (id && method === 'DELETE') {
      db.prepare('DELETE FROM decks WHERE id = ?').run(id);
      return send(res, 200, { ok: true });
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(e.message);
    send(res, 500, { error: 'Server error' });
  }
}).listen(PORT, () => console.log(`Open http://localhost:${PORT}`));
