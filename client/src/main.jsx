import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { RotateCcw, Trophy, Circle, Info, Wifi, WifiOff } from "lucide-react";
import { motion } from "framer-motion";
import "./style.css";

const BOARD_SIZE = 15;
const EMPTY = 0;
const BLACK = 1;
const WHITE = 2;
const SERVER_URL = "wss://omok-online-server.onrender.com";

function createBoard() {
  return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(EMPTY));
}

function createRoomId() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function stoneName(value) {
  if (value === BLACK || value === "BLACK") return "흑돌";
  if (value === WHITE || value === "WHITE") return "백돌";
  return "없음";
}

function stoneValue(stone) {
  if (stone === "BLACK") return BLACK;
  if (stone === "WHITE") return WHITE;
  return EMPTY;
}

function cloneBoard(board) {
  return board.map((row) => [...row]);
}

function App() {
  const socketRef = useRef(null);
  const [board, setBoard] = useState(createBoard);
  const [roomId, setRoomId] = useState(createRoomId);
  const [joinCode, setJoinCode] = useState("");
  const [nickname, setNickname] = useState("Player");
  const [myStone, setMyStone] = useState(null);
  const [myPlayerId, setMyPlayerId] = useState(null);
  const [turn, setTurn] = useState(BLACK);
  const [winner, setWinner] = useState(null);
  const [history, setHistory] = useState([]);
  const [lastMove, setLastMove] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState("연결 안 됨");
  const [players, setPlayers] = useState([]);
  const [message, setMessage] = useState("서버를 실행한 뒤 연결 버튼을 눌러주세요.");

  const isConnected = connectionStatus === "서버 연결됨" || connectionStatus === "방 입장 완료";
  const myTurn = myStone && stoneValue(myStone) === turn && !winner;

  const victoryTitle = winner ? `${stoneName(winner)} 승리!` : "";
  const victorySubText = winner
    ? stoneValue(myStone) === winner
      ? "축하합니다. 당신이 승리했습니다."
      : myStone
        ? "상대가 승리했습니다."
        : "게임이 종료되었습니다."
    : "";

  const statusText = useMemo(() => {
    if (winner) return `${stoneName(winner)} 승리!`;
    if (!myStone) return `${stoneName(turn)} 차례`;
    return myTurn ? `내 차례: ${stoneName(myStone)}` : `상대 차례: ${stoneName(turn)}`;
  }, [turn, winner, myStone, myTurn]);

  const resetLocalGame = () => {
    setBoard(createBoard());
    setTurn(BLACK);
    setWinner(null);
    setHistory([]);
    setLastMove(null);
  };

  const rebuildBoardFromRoom = (room) => {
    const nextBoard = createBoard();
    for (const move of room.history || []) {
      nextBoard[move.row][move.col] = stoneValue(move.stone);
    }
    setBoard(nextBoard);
    setHistory((room.history || []).map((move) => ({ ...move, player: stoneValue(move.stone) })));
    setTurn(stoneValue(room.turn));
    setWinner(room.winner ? stoneValue(room.winner) : null);
    const last = room.history?.[room.history.length - 1];
    setLastMove(last ? { row: last.row, col: last.col } : null);
  };

  const syncRoomState = (room) => {
    setRoomId(room.roomId);
    setPlayers(room.players || []);
    rebuildBoardFromRoom(room);
  };

  const connectServer = () => {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      setMessage("이미 서버에 연결되어 있습니다.");
      return;
    }
    const socket = new WebSocket(SERVER_URL);
    socketRef.current = socket;
    setConnectionStatus("연결 중...");

    socket.onopen = () => {
      setConnectionStatus("서버 연결됨");
      setMessage("서버 연결 완료. 방을 만들거나 방 코드로 입장하세요.");
    };

    socket.onmessage = (event) => {
      const data = JSON.parse(event.data);
      switch (data.type) {
        case "CONNECTED":
          setMessage(data.message);
          break;
        case "JOINED_ROOM":
          setConnectionStatus("방 입장 완료");
          setMyStone(data.you.stone);
          setMyPlayerId(data.you.playerId);
          syncRoomState(data.room);
          setMessage(`${stoneName(data.you.stone)}로 입장했습니다.`);
          break;
        case "ROOM_UPDATED":
          syncRoomState(data.room);
          if (data.message) setMessage(data.message);
          break;
        case "STONE_PLACED":
          syncRoomState(data.room);
          if (data.room.winner) setMessage(`${stoneName(data.room.winner)} 승리!`);
          else if (data.move.playerId === myPlayerId) setMessage(`${data.move.row + 1}행 ${data.move.col + 1}열에 착수했습니다.`);
          else setMessage(`상대가 ${data.move.row + 1}행 ${data.move.col + 1}열에 착수했습니다.`);
          break;
        case "ROOM_RESET":
          syncRoomState(data.room);
          setMessage("방 게임이 초기화되었습니다.");
          break;
        case "ERROR":
          setMessage(data.message);
          break;
        default:
          console.log("알 수 없는 서버 메시지:", data);
      }
    };

    socket.onclose = () => {
      setConnectionStatus("연결 끊김");
      setMessage("서버와 연결이 끊겼습니다.");
      socketRef.current = null;
    };
    socket.onerror = () => {
      setConnectionStatus("연결 오류");
      setMessage("서버 연결 오류가 발생했습니다. 서버 실행 여부를 확인하세요.");
    };
  };

  const sendToServer = (data) => {
    if (socketRef.current?.readyState !== WebSocket.OPEN) {
      setMessage("서버에 연결되어 있지 않습니다.");
      return false;
    }
    socketRef.current.send(JSON.stringify(data));
    return true;
  };

  const createRoom = () => {
    const nextRoomId = createRoomId();
    resetLocalGame();
    setRoomId(nextRoomId);
    sendToServer({ type: "JOIN_ROOM", roomId: nextRoomId, nickname });
  };

  const joinRoom = () => {
    const code = joinCode.trim().toUpperCase();
    if (!code) {
      setMessage("입장할 방 코드를 입력해주세요.");
      return;
    }
    resetLocalGame();
    setRoomId(code);
    sendToServer({ type: "JOIN_ROOM", roomId: code, nickname });
  };

  const placeStone = (row, col) => {
    if (winner) return;
    if (!myStone) return setMessage("먼저 방에 입장해야 합니다.");
    if (!myTurn) return setMessage("지금은 내 차례가 아닙니다.");
    if (board[row][col] !== EMPTY) return;
    sendToServer({ type: "PLACE_STONE", roomId, move: { row, col, stone: myStone } });
  };

  const resetRoom = () => {
    sendToServer({ type: "RESET_ROOM", roomId });
  };

  const copyInviteCode = async () => {
    try {
      await navigator.clipboard.writeText(roomId);
      setMessage(`초대 코드가 복사되었습니다: ${roomId}`);
    } catch {
      setMessage(`초대 코드: ${roomId}`);
    }
  };

  useEffect(() => () => socketRef.current?.close(), []);

  return (
    <main className="page">
      {winner && (
        <div className={`victory-overlay ${winner === BLACK ? "black-win" : "white-win"}`}>
          <div className="confetti c1" />
          <div className="confetti c2" />
          <div className="confetti c3" />
          <div className="confetti c4" />
          <div className="victory-card">
            <div className={`victory-stone ${winner === BLACK ? "black" : "white"}`} />
            <h2>{victoryTitle}</h2>
            <p>{victorySubText}</p>
            <button className="btn dark" onClick={resetRoom}>다시 시작</button>
          </div>
        </div>
      )}

      <div className="layout">
        <section className="card board-card">
          <div className="topbar">
            <div>
              <h1>온라인 1vs1 오목</h1>
              <p>React + Node.js WebSocket 실시간 대전</p>
            </div>
            <div className="status-pill">{winner ? <Trophy size={20} /> : <Circle size={20} />} {statusText}</div>
          </div>
          <div className="board-wrap">
            <div className="board" aria-label="15x15 오목판">
              {Array.from({ length: BOARD_SIZE }).map((_, i) => (
                <React.Fragment key={`line-${i}`}>
                  <span
                    className="board-line horizontal"
                    style={{ top: `calc(var(--board-padding) + ${i} * var(--board-gap))` }}
                  />
                  <span
                    className="board-line vertical"
                    style={{ left: `calc(var(--board-padding) + ${i} * var(--board-gap))` }}
                  />
                </React.Fragment>
              ))}

              {board.map((row, r) =>
                row.map((cell, c) => {
                  const isLast = lastMove?.row === r && lastMove?.col === c;
                  const pointStyle = {
                    left: `calc(var(--board-padding) + ${c} * var(--board-gap))`,
                    top: `calc(var(--board-padding) + ${r} * var(--board-gap))`,
                  };

                  return (
                    <button
                      key={`${r}-${c}`}
                      onClick={() => placeStone(r, c)}
                      className="point"
                      style={pointStyle}
                      aria-label={`${r + 1}행 ${c + 1}열 교차점`}
                    >
                      {cell !== EMPTY && (
                        <motion.span
                          initial={{ scale: 0.3, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          className={`stone ${cell === BLACK ? "black" : "white"}`}
                        />
                      )}
                      {isLast && <span className="last-dot" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </section>

        <aside className="side">
          <section className="card">
            <h2>온라인 연결</h2>
            <div className="notice">
              <p className="small">상태</p>
              <b>{isConnected ? <Wifi size={18} /> : <WifiOff size={18} />} {connectionStatus}</b>
              <p>{message}</p>
            </div>
            <button className="btn dark" onClick={connectServer}>서버 연결</button>
            <input value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="닉네임" />
            <div className="room-code"><span>현재 방 코드</span><strong>{roomId}</strong><button onClick={copyInviteCode}>복사</button></div>
            <button className="btn gold" onClick={createRoom}>새 방 만들기</button>
            <input value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} placeholder="입장할 방 코드" />
            <button className="btn dark" onClick={joinRoom}>방 코드로 입장</button>
          </section>

          <section className="card">
            <h2>방 플레이어</h2>
            {players.length === 0 && <p className="muted">아직 입장한 플레이어가 없습니다.</p>}
            {players.map((player) => <div key={player.playerId} className="player"><b>{player.nickname}</b><span>{stoneName(player.stone)}</span></div>)}
          </section>

          <section className="card">
            <h2>게임 조작</h2>
            <button className="btn gold" onClick={resetRoom}><RotateCcw size={16} /> 방 게임 초기화</button>
          </section>

          <section className="card">
            <h2><Info size={18} /> 다음 개선 방향</h2>
            <ol>
              <li>친구 접속용 서버 배포</li>
              <li>초대 링크 자동 생성</li>
              <li>재접속 복구</li>
              <li>전적 저장 DB 연결</li>
            </ol>
          </section>
        </aside>
      </div>
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
