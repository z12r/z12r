import React, { useEffect } from 'react';
import { RefreshCw, ArrowLeftRight, Eye } from 'lucide-react';
import { sfx } from '../lib/sound.js';

export default function ConnectFourGame({ socket, room, myId, lang, t }) {
  const gs = room.gameState;
  const seats = Array.isArray(gs.seats) ? gs.seats : [];
  const board = Array.isArray(gs.board) ? gs.board : [];
  const p0 = room.players.find((p) => p.id === seats[0]);
  const p1 = room.players.find((p) => p.id === seats[1]);
  const isPlayer = seats.includes(myId);
  const isMyTurn = gs.winner === null && seats[gs.turn] === myId;
  const isHost = room.hostId === myId;

  useEffect(() => {
    if (gs.winner !== null && gs.winner !== 'draw') {
      sfx.win();
    }
  }, [gs.winner]);

  const isWinCell = (r, c) => gs.winningCells?.some(([wr, wc]) => wr === r && wc === c);

  if (!board.length || seats.length < 2) return <div className="panel" role="alert">{t.gameUnavailable || 'Game board unavailable.'}</div>;

  return (
    <div className="c4-board-wrap">
      <div className="game-topbar" style={{ width: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div className="pill" style={{ borderColor: gs.turn === 0 && gs.winner === null ? '#e11d48' : 'var(--border)' }}>
            <span style={{ width: 12, height: 12, borderRadius: '50%', background: '#e11d48', display: 'inline-block' }} />
            {p0?.name || 'P1'} ({gs.matchScores?.[seats[0]] || 0})
          </div>
          <span style={{ color: 'var(--text-muted)', fontWeight: 800 }}>VS</span>
          <div className="pill" style={{ borderColor: gs.turn === 1 && gs.winner === null ? '#eab308' : 'var(--border)' }}>
            <span style={{ width: 12, height: 12, borderRadius: '50%', background: '#eab308', display: 'inline-block' }} />
            {p1?.name || 'P2'} ({gs.matchScores?.[seats[1]] || 0})
          </div>
        </div>

        <div>
          {!isPlayer && (
            <span className="pill">
              <Eye size={14} /> {t.spectating}
            </span>
          )}
          {gs.winner === null ? (
            <span className="pill" style={{ background: isMyTurn ? 'rgba(35,165,90,0.2)' : 'var(--bg-surface)', color: isMyTurn ? '#57f287' : 'var(--text-main)', marginInlineStart: 8 }}>
              {isMyTurn ? t.yourTurn : `${t.waitingTurn} ${(gs.turn === 0 ? p0 : p1)?.name || ''}`}
            </span>
          ) : (
            <span className="pill" style={{ background: 'rgba(245,158,11,0.2)', color: '#fbbf24' }}>
              {gs.winner === 'draw'
                ? t.drawResult
                : `${t.winnerIs} ${(gs.winner === 0 ? p0 : p1)?.name || ''}`}
            </span>
          )}
        </div>
      </div>

      <div className="c4-board">
        {board.map((row, r) =>
          row.map((cell, c) => (
            <button
              key={`${r}-${c}`}
              className={`c4-cell ${cell === 0 ? 'p0' : cell === 1 ? 'p1' : ''} ${isWinCell(r, c) ? 'win' : ''}`}
              disabled={!isMyTurn}
              onClick={() => {
                sfx.click();
                socket.emit('c4:drop', { col: c });
              }}
              aria-label={`Column ${c + 1}`}
            />
          ))
        )}
      </div>

      {gs.winner !== null && isHost && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" onClick={() => socket.emit('board:rematch', { swap: false })}>
            <RefreshCw size={16} /> {t.rematch}
          </button>
          <button className="btn btn-ghost" onClick={() => socket.emit('board:rematch', { swap: true })}>
            <ArrowLeftRight size={16} /> {t.swapRematch}
          </button>
        </div>
      )}
    </div>
  );
}
