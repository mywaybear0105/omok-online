const WebSocket = require("ws");

const PORT = 8080;
const BOARD_SIZE = 15;
const EMPTY = null;
const BLACK = "BLACK";
const WHITE = "WHITE";

const server = new WebSocket.Server({ port: PORT });
const rooms = new Map();

function createBoard() { return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(EMPTY)); }
function nextStone(stone) { return stone === BLACK ? WHITE : BLACK; }
function send(ws, data) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data)); }
function broadcastRoom(roomId, data) { const room = rooms.get(roomId); if (!room) return; for (const player of room.players) send(player.ws, data); }

function checkWinner(board, row, col, stone) {
  const directions = [[0,1],[1,0],[1,1],[1,-1]];
  for (const [dr, dc] of directions) {
    let count = 1;
    for (const sign of [1, -1]) {
      let nr = row + dr * sign;
      let nc = col + dc * sign;
      while (nr >= 0 && nr < BOARD_SIZE && nc >= 0 && nc < BOARD_SIZE && board[nr][nc] === stone) {
        count += 1; nr += dr * sign; nc += dc * sign;
      }
    }
    if (count >= 5) return true;
  }
  return false;
}

function getRoomState(roomId) {
  const room = rooms.get(roomId);
  if (!room) return null;
  return {
    roomId,
    playerCount: room.players.length,
    players: room.players.map((p) => ({ playerId: p.playerId, nickname: p.nickname, stone: p.stone })),
    board: room.board,
    history: room.history,
    turn: room.turn,
    winner: room.winner,
  };
}

function createRoomIfMissing(roomId) {
  if (!rooms.has(roomId)) rooms.set(roomId, { players: [], board: createBoard(), history: [], turn: BLACK, winner: null, createdAt: Date.now() });
  return rooms.get(roomId);
}

function joinRoom(ws, payload) {
  const roomId = String(payload.roomId || "").trim().toUpperCase();
  const nickname = String(payload.nickname || "Player").trim().slice(0, 16);
  if (!roomId) return send(ws, { type: "ERROR", message: "방 코드가 없습니다." });
  const room = createRoomIfMissing(roomId);
  if (room.players.length >= 2) return send(ws, { type: "ERROR", message: "이미 가득 찬 방입니다." });
  const playerId = Math.random().toString(36).slice(2, 10);
  const stone = room.players.length === 0 ? BLACK : WHITE;
  room.players.push({ ws, roomId, playerId, nickname, stone });
  ws.roomId = roomId; ws.playerId = playerId; ws.stone = stone;
  send(ws, { type: "JOINED_ROOM", room: getRoomState(roomId), you: { playerId, nickname, stone } });
  broadcastRoom(roomId, { type: "ROOM_UPDATED", room: getRoomState(roomId) });
}

function placeStone(ws, payload) {
  const room = rooms.get(ws.roomId);
  if (!room) return send(ws, { type: "ERROR", message: "방을 찾을 수 없습니다." });
  if (room.players.length < 2) return send(ws, { type: "ERROR", message: "상대방이 입장해야 시작할 수 있습니다." });
  if (room.winner) return send(ws, { type: "ERROR", message: "이미 종료된 게임입니다." });
  if (ws.stone !== room.turn) return send(ws, { type: "ERROR", message: "지금은 내 차례가 아닙니다." });
  const move = payload.move;
  if (!move || typeof move.row !== "number" || typeof move.col !== "number") return send(ws, { type: "ERROR", message: "잘못된 착수 데이터입니다." });
  if (move.row < 0 || move.row >= BOARD_SIZE || move.col < 0 || move.col >= BOARD_SIZE) return send(ws, { type: "ERROR", message: "보드 범위를 벗어났습니다." });
  if (room.board[move.row][move.col] !== EMPTY) return send(ws, { type: "ERROR", message: "이미 돌이 놓인 자리입니다." });
  room.board[move.row][move.col] = ws.stone;
  const normalizedMove = { row: move.row, col: move.col, moveNumber: room.history.length + 1, playerId: ws.playerId, stone: ws.stone, createdAt: Date.now() };
  room.history.push(normalizedMove);
  if (checkWinner(room.board, move.row, move.col, ws.stone)) room.winner = ws.stone;
  else room.turn = nextStone(room.turn);
  broadcastRoom(ws.roomId, { type: "STONE_PLACED", move: normalizedMove, room: getRoomState(ws.roomId) });
}

function resetRoom(ws) {
  const room = rooms.get(ws.roomId);
  if (!room) return;
  room.board = createBoard(); room.history = []; room.turn = BLACK; room.winner = null;
  broadcastRoom(ws.roomId, { type: "ROOM_RESET", room: getRoomState(ws.roomId) });
}

function leaveRoom(ws) {
  const roomId = ws.roomId; if (!roomId) return;
  const room = rooms.get(roomId); if (!room) return;
  room.players = room.players.filter((p) => p.ws !== ws);
  if (room.players.length === 0) rooms.delete(roomId);
  else broadcastRoom(roomId, { type: "ROOM_UPDATED", room: getRoomState(roomId), message: "상대방이 방을 나갔습니다." });
}

server.on("connection", (ws) => {
  send(ws, { type: "CONNECTED", message: "오목 서버에 연결되었습니다." });
  ws.on("message", (raw) => {
    let data;
    try { data = JSON.parse(raw.toString()); } catch { return send(ws, { type: "ERROR", message: "JSON 형식이 올바르지 않습니다." }); }
    if (data.type === "JOIN_ROOM") joinRoom(ws, data);
    else if (data.type === "PLACE_STONE") placeStone(ws, data);
    else if (data.type === "RESET_ROOM") resetRoom(ws);
    else send(ws, { type: "ERROR", message: `알 수 없는 요청입니다: ${data.type}` });
  });
  ws.on("close", () => leaveRoom(ws));
  ws.on("error", () => leaveRoom(ws));
});

console.log(`오목 WebSocket 서버 실행 중: ws://localhost:${PORT}`);
