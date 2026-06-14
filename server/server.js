const express = require('express');
const { spawn } = require('child_process');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { WebSocketServer } = require('ws');

const app = express();
app.use(express.json());
app.use(cors());

// Directory where profile pictures are stored
let PROFILE_PICTURES_DIR;

// Multer storage: keep original extension, use patient id as filename
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, PROFILE_PICTURES_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueName = `${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`;
    cb(null, uniqueName);
  },
});

const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed (jpeg, png, gif, webp)'));
    }
  },
});

// Upload a profile picture; returns the accessible URL
app.post('/upload-profile-picture', upload.single('image'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }
  const relativePath = `ProfilePictures/${req.file.filename}`;
  res.json({ url: relativePath });
});

// Delete a profile picture by filename
app.delete('/profile-pictures/:filename', (req, res) => {
  const filename = path.basename(req.params.filename); // prevent path traversal
  const filePath = path.join(PROFILE_PICTURES_DIR, filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found' });
  }
  fs.unlinkSync(filePath);
  res.json({ message: 'Deleted' });
});

let gameProcess = null;

app.post('/start-game', (req, res) => {
  if (gameProcess) {
    return res.status(400).json({ message: 'Game is already running' });
  }

  const exePath = 'C:\\MyGame\\Build\\MyVRGame.exe';

  if (!fs.existsSync(exePath)) {
    return res.status(500).json({ message: 'Game executable not found' });
  }

  try {
    gameProcess = spawn(exePath, [], {
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (err) {
    gameProcess = null;
    return res.status(500).json({ message: 'Failed to start game', error: err.message });
  }

  gameProcess.on('error', (err) => {
    console.error('Game process error:', err.message);
    gameProcess = null;
  });

  gameProcess.on('exit', () => {
    gameProcess = null;
  });

  res.json({ message: 'Game started' });
});

app.post('/stop-game', (req, res) => {
  if (!gameProcess) {
    return res.status(400).json({ message: 'Game is not running' });
  }

  gameProcess.kill();
  gameProcess = null;

  res.json({ message: 'Game stopped' });
});

app.get('/status', (req, res) => {
  res.json({
    server: true,
    gameRunning: !!gameProcess,
    unityConnected: !!gameClient && gameClient.readyState === gameClient.OPEN,
  });
});

// ── WebSocket relay ────────────────────────────────────────────────────────
// Unity connects and sends stats; Angular clients receive them.
// Message format from Unity:  { "type": "stats", "score": 0, "timeElapsed": 0, ... }
// Special message from Unity:  { "type": "session_end" }

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

/** All currently connected Angular viewer clients */
const viewerClients = new Set();
/** The active Unity game connection (at most one) */
let gameClient = null;
/** Latest stats snapshot — sent to new Angular clients on connect */
let latestStats = null;

wss.on('connection', (ws, req) => {
  // Client identification:
  // - Unity identifies as { "client": "unity" } — this is the command recipient
  // - Stats reporter identifies as { "client": "stats_reporter" } — sends stats only
  // - Angular viewers connect without identification — they listen and send commands
  let identified = false;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    // First message: client identification
    if (!identified) {
      identified = true;
      if (msg.client === 'unity') {
        // This is WaitingLobbyManager — the command recipient
        gameClient = ws;
        console.log('Unity game connected');
        // Notify all Angular viewers that Unity is now connected
        const notify = JSON.stringify({ type: 'unity_connected' });
        for (const viewer of viewerClients) {
          if (viewer.readyState === viewer.OPEN) viewer.send(notify);
        }
        return;
      } else if (msg.client === 'stats_reporter') {
        // This is GameStatsReporter — treat it as a viewer (stats-only)
        viewerClients.add(ws);
        console.log('Stats reporter connected');
        // Send current connection state to stats reporter
        if (gameClient && gameClient.readyState === gameClient.OPEN) {
          ws.send(JSON.stringify({ type: 'unity_connected' }));
        }
        return;
      } else {
        // Angular viewer (no client field)
        viewerClients.add(ws);
        // If Unity is already connected, tell this viewer immediately
        if (gameClient && gameClient.readyState === gameClient.OPEN) {
          ws.send(JSON.stringify({ type: 'unity_connected' }));
        }
        // Also send the last known stats so the UI isn't blank
        if (latestStats) {
          ws.send(JSON.stringify(latestStats));
        }
        return;
      }
    }

    // Subsequent messages
    if (ws === gameClient) {
      // Unity → relay to all Angular viewers
      if (msg.type === 'stats') {
        latestStats = msg;
      } else if (msg.type === 'session_end') {
        latestStats = null;
      }
      const payload = JSON.stringify(msg);
      for (const viewer of viewerClients) {
        if (viewer.readyState === viewer.OPEN) {
          viewer.send(payload);
        }
      }
    } else if (viewerClients.has(ws)) {

      if (msg.type === 'stats') {

        latestStats = msg;

        const payload = JSON.stringify(msg);

        for (const viewer of viewerClients) {
          if (viewer !== ws && viewer.readyState === viewer.OPEN) {
            viewer.send(payload);
          }
        }
        return;
      }

      if (gameClient && gameClient.readyState === gameClient.OPEN) {
        gameClient.send(JSON.stringify(msg));
      }
    }
  });

  ws.on('close', () => {
    if (ws === gameClient) {
      console.log('Unity game disconnected');
      gameClient = null;
      latestStats = null;
      // Notify Angular clients that the game is gone
      const payload = JSON.stringify({ type: 'game_disconnected' });
      for (const viewer of viewerClients) {
        if (viewer.readyState === viewer.OPEN) {
          viewer.send(payload);
        }
      }
    } else {
      viewerClients.delete(ws);
      console.log('Viewer/stats client disconnected');
    }
  });

  ws.on('error', (err) => console.error('WebSocket error:', err.message));
});

function startServer() {

  const isDev = process.env.NODE_ENV !== 'production';

  PROFILE_PICTURES_DIR = isDev
    ? path.join(__dirname, '../', 'ProfilePictures')
    : path.join(process.resourcesPath, 'ProfilePictures');

  if (!fs.existsSync(PROFILE_PICTURES_DIR)) {
    fs.mkdirSync(PROFILE_PICTURES_DIR, { recursive: true });
  }

  console.log('Profile pictures directory:', PROFILE_PICTURES_DIR);

  app.use('/profile-pictures', express.static(PROFILE_PICTURES_DIR));

  return server.listen(3000, '0.0.0.0', () => {
    console.log('Launcher server running on port 3000');
  });
}

module.exports = { startServer };

module.exports = { startServer };