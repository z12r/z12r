import React, { useEffect } from 'react';
import { RefreshCw, ArrowLeftRight, Eye } from 'lucide-react';
import { sfx } from '../lib/sound.js';

export default function TicTacToeGame({ socket, room, myId, t, timeLeft }) {
  const gs = room.gameState;
  const seats = Array.isArray(gs.seats) ? gs.seats : [];
  const board = Array.isArray(gs.board) ? gs.board : [];
  const p0 = room.players.find((p) => p.id === seats[0]);
  const p1 = room.players.find((p) => p.id === seats[1]);
  const isPlayer = seats.includes(myId);
  const isMyTurn = gs.winner === null && seats[gs.turn] === myId;
  const isHost = room.hostId === myId;
  const seatedHumans = [p0, p1].filter((p) => p && !p.isBot && p.connected !== false);
  const seatedReady = seatedHumans.filter((p) => p.ready).length;
  const allSeatedReady = seatedHumans.length > 0 && seatedReady === seatedHumans.length;

  useEffect(() => {
    if (gs.winner !== null && gs.winner !== 'draw') sfx.win();
  }, [gs.winner]);

  if (!board.length || !gs.size) return <div className="panel" role="alert">{t.gameUnavailable || 'Game board unavailable.'}</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
      <div className="game-topbar" style={{ width: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="pill" style={{ color: '#ff6b9d', borderColor: gs.turn === 0 && gs.winner === null ? '#ff6b9d' : 'var(--border)' }}>
            ✕ {p0?.name} ({gs.matchScores?.[seats[0]] || 0})
          </span>
          <span style={{ color: 'var(--text-muted)', fontWeight: 800 }}>VS</span>
          <span className="pill" style={{ color: '#38bdf8', borderColor: gs.turn === 1 && gs.winner === null ? '#38bdf8' : 'var(--border)' }}>
            ◯ {p1?.name} ({gs.matchScores?.[seats[1]] || 0})
          </span>
        </div>

        <div>
          {!isPlayer && (
            <span className="pill"><Eye size={14} /> {t.spectating}</span>
          )}
          {gs.winner === null ? (
            <span className="pill" style={{ marginInlineStart: 8, color: isMyTurn ? '#57f287' : 'var(--text-main)' }}>
              {isMyTurn ? t.yourTurn : `${t.waitingTurn} ${(gs.turn === 0 ? p0 : p1)?.name || ''}`}{timeLeft ? ` • ⏱ ${timeLeft}` : ''}
            </span>
          ) : (
            <span className="pill" style={{ color: '#fbbf24' }}>
              {gs.winner === 'draw' ? t.drawResult : `${t.winnerIs} ${(gs.winner === 0 ? p0 : p1)?.name || ''}`}
            </span>
          )}
        </div>
      </div>

      <div dir="ltr"
        className="ttt-grid"
        style={{
          gridTemplateColumns: `repeat(${gs.size}, minmax(0, 1fr))`,
          width: 'min(320px, 100%)', margin: '0 auto',
        }}
      >
        {board.map((cell, idx) => {
          const win = gs.winningLine?.includes(idx);
          return (
            <button
              key={idx}
              className={`ttt-cell ${cell === 0 ? 'x' : cell === 1 ? 'o' : ''} ${win ? 'win' : ''}`}
              style={{ width: '100%', aspectRatio: '1', height: 'auto', fontSize: gs.size === 4 ? 32 : 40 }}
              disabled={!isMyTurn || cell !== null}
              aria-label={`cell ${idx + 1}${cell === 0 ? ' X' : cell === 1 ? ' O' : ''}`}
              onClick={() => {
                sfx.click();
                socket.emit('ttt:play', { index: idx });
              }}
            >
              {cell === 0 ? '✕' : cell === 1 ? '◯' : ''}
            </button>
          );
        })}
      </div>

      {gs.winner !== null && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <div role="status" style={{ fontWeight: 800, color: allSeatedReady ? '#57f287' : '#fbbf24' }}>
            {allSeatedReady ? `✅ ${t.ready} (${seatedReady}/${seatedHumans.length})` : `⏳ ${t.readyAgain} (${seatedReady}/${seatedHumans.length})`}
          </div>
          {isHost && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button className="btn btn-primary" style={{ minHeight: 52 }} disabled={!allSeatedReady} onClick={() => socket.emit('board:rematch', { swap: false })}>
                <RefreshCw size={16} /> {allSeatedReady ? t.rematch : `${t.waitingReady} (${seatedReady}/${seatedHumans.length})`}
              </button>
              <button className="btn btn-ghost" style={{ minHeight: 52 }} disabled={!allSeatedReady} onClick={() => socket.emit('board:rematch', { swap: true })}>
                <ArrowLeftRight size={16} /> {t.swapRematch}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
