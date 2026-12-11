// A stand-in for the Flow (Green-API compatible) HTTP API, for offline tests only.
// Speaks the four calls wa-group.mjs uses: getStateInstance, getChatHistory,
// sendMessage, lastIncomingMessages. History is returned newest first.
import http from 'node:http';

export async function startFakeFlow({ instance, token }) {
  const st = { chats: {}, sent: [], failSend: false, calls: [], last: [], state: 'authorized', n: 0 };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const ch of req) body += ch;
    const reply = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const m = req.url.match(/^\/waInstance([^/]+)\/([^/]+)\/([^/?]+)(\?.*)?$/);
    if (!m || m[1] !== instance || m[3] !== token) return reply(401, { error: 'unauthorized' });
    const method = m[2];
    const json = body ? JSON.parse(body) : {};
    st.calls.push(method);
    if (method === 'getStateInstance') return reply(200, { stateInstance: st.state });
    if (method === 'getChatHistory') return reply(200, (st.chats[json.chatId] || []).slice().reverse().slice(0, json.count || 100));
    if (method === 'lastIncomingMessages') return reply(200, st.last);
    if (method === 'sendMessage') {
      if (st.failSend) return reply(500, { error: 'down' });
      st.sent.push(json);
      const id = 'out-' + ++st.n;
      (st.chats[json.chatId] ||= []).push({ type: 'outgoing', idMessage: id, timestamp: Math.floor(Date.now() / 1000), typeMessage: 'textMessage', chatId: json.chatId, textMessage: json.message });
      return reply(200, { idMessage: id });
    }
    return reply(404, { error: 'unknown method' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  // An incoming message, as Flow lists it in getChatHistory.
  st.incoming = (chatId, senderId, text, extra = {}) => {
    const msg = { type: 'incoming', idMessage: 'in-' + ++st.n, timestamp: Math.floor(Date.now() / 1000) + st.n, typeMessage: 'textMessage', chatId, senderId, senderName: 'x', textMessage: text, ...extra };
    (st.chats[chatId] ||= []).push(msg);
    return msg;
  };
  st.close = () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); });
  return { base, st };
}
