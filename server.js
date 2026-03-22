const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;

// Serve static files
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, `http://localhost:${PORT}`).pathname;
  let filePath = pathname === '/' ? '/index.html' : pathname;
  filePath = path.join(__dirname, filePath);
  const ext = path.extname(filePath);
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': types[ext] || 'text/plain' });
    res.end(data);
  });
});

// Rooms: Map<roomId, { state, clients: Set<{ws, user}> }>
const rooms = new Map();

const COLORS = [
  '#3B82F6', '#EF4444', '#10B981', '#F59E0B', '#8B5CF6',
  '#EC4899', '#06B6D4', '#F97316', '#6366F1', '#14B8A6'
];

function getRoom(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, { state: null, clients: new Set() });
  }
  return rooms.get(roomId);
}

function broadcast(room, msg, exclude = null) {
  const data = JSON.stringify(msg);
  for (const client of room.clients) {
    if (client.ws !== exclude && client.ws.readyState === 1) {
      client.ws.send(data);
    }
  }
}

const wss = new WebSocketServer({ server });

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const roomId = url.searchParams.get('room') || 'default';
  const userName = url.searchParams.get('name') || 'Anonymous';
  const userId = Math.random().toString(36).slice(2, 8);
  const userColor = COLORS[Math.floor(Math.random() * COLORS.length)];

  const room = getRoom(roomId);
  const client = { ws, user: { id: userId, name: userName, color: userColor, cursor: null } };
  room.clients.add(client);

  // Send current state + user list to new client
  const users = Array.from(room.clients).map(c => c.user);
  ws.send(JSON.stringify({
    type: 'init',
    userId,
    userColor,
    state: room.state,
    users
  }));

  // Notify others
  broadcast(room, { type: 'user-joined', user: client.user }, ws);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {
      case 'state-update':
        room.state = msg.state;
        broadcast(room, { type: 'state-update', state: msg.state, from: userId }, ws);
        break;

      case 'cursor':
        client.user.cursor = msg.cursor;
        broadcast(room, { type: 'cursor', userId, cursor: msg.cursor, name: userName, color: userColor }, ws);
        break;

      case 'section-change':
        broadcast(room, { type: 'section-change', userId, section: msg.section, name: userName, color: userColor }, ws);
        break;
    }
  });

  ws.on('close', () => {
    room.clients.delete(client);
    broadcast(room, { type: 'user-left', userId });
    if (room.clients.size === 0) {
      // Keep room state for a while, clean up after 30 min
      setTimeout(() => {
        if (room.clients.size === 0) rooms.delete(roomId);
      }, 30 * 60 * 1000);
    }
  });
});

server.listen(PORT, () => {
  console.log(`\n  Design System Builder`);
  console.log(`  ─────────────────────`);
  console.log(`  Local:   http://localhost:${PORT}`);
  console.log(`  Share:   http://localhost:${PORT}?room=my-project\n`);
  console.log(`  Add ?room=ROOM_NAME&name=YOUR_NAME to collaborate\n`);
});
