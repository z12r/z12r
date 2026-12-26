import React, { useEffect } from 'react';
import { Zap } from 'lucide-react';
import { sfx } from '../lib/sound.js';

export default function ReactionArenaGame({ socket, room, myId, lang }) {
  const gs = room.gameState;
  const myTime = gs.times?.[myId];
  const times = gs.times || {};

  useEffect(() => {
    if (gs.subPhase === 'go') sfx.go();
  }, [gs.subPhase, gs.round]);

  const padState =
    gs.subPhase === 'round_end'
      ? 'done'
      : myTime !== undefined
        ? 'done'
        : gs.subPhase === 'go'
          ? 'go'
          : 'waiting';

  const handleTap = (e) => {
    e?.preventDefault();
    if (gs.subPhase === 'round_end' || myTime !== undefined) return;
    if (gs.subPhase === 'waiting') sfx.wrong();
    else sfx.correct();
    socket.emit('reaction:tap');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="game-topbar">
        <span className="pill">
          <Zap size={14} /> {lang === 'ar' ? `جولة ${gs.round} / ${gs.totalRounds}` : `Round ${gs.round} / ${gs.totalRounds}`}
        </span>
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          {lang === 'ar' ? 'الأسرع بالملي ثانية يحصد أعلى النقاط!' : 'Fastest millisecond reaction wins!'}
        </span>
      </div>

      <button
        className={`reaction-pad ${padState}`}
        onPointerDown={handleTap}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.repeat) e.preventDefault(); }}
        style={{ touchAction: 'manipulation' }}
      >
        {myTime === 'false_start' ? (
          <>
            <span>⚠️ {lang === 'ar' ? 'ضغطت مبكراً!' : 'Too Early!'}</span>
            <span style={{ fontSize: 15, fontWeight: 600, opacity: 0.85 }}>
              {lang === 'ar' ? 'تم استبعادك من هذه الجولة فقط' : 'False start — sit tight for next round'}
            </span>
          </>
        ) : typeof myTime === 'number' ? (
          <>
            <span>⚡ {myTime} ms</span>
            <span style={{ fontSize: 15, fontWeight: 600, opacity: 0.85 }}>
              {lang === 'ar' ? 'بانتظار بقية اللاعبين...' : 'Waiting for other players...'}
            </span>
          </>
        ) : gs.subPhase === 'waiting' ? (
          <>
            <span>{lang === 'ar' ? 'انتظر اللون الأخضر...' : 'Wait for Green...'}</span>
            <span style={{ fontSize: 14, fontWeight: 600, opacity: 0.85 }}>
              {lang === 'ar' ? 'لا تضغط الآن!' : 'Do not tap yet!'}
            </span>
          </>
        ) : gs.subPhase === 'go' ? (
          <>
            <span>🚀 {lang === 'ar' ? 'اضغط الآن!!' : 'TAP NOW!!'}</span>
          </>
        ) : (
          <span>{lang === 'ar' ? 'تجهّز للجولة التالية...' : 'Get ready for next round...'}</span>
        )}
      </button>

      <div className="panel" style={{ padding: 14 }}>
        <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--text-muted)', marginBottom: 10 }}>
          {lang === 'ar' ? 'نتائج هذه الجولة' : 'Round Timings'}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 8 }}>
          {room.players.map((p) => {
            const val = times[p.id];
            const isWinner = gs.roundWinnerId === p.id;
            return (
              <div
                key={p.id}
                className="player-row"
                style={{
                  borderColor: isWinner ? '#57f287' : 'var(--border)',
                  background: isWinner ? 'rgba(35,165,90,0.16)' : 'var(--bg-surface)',
                }}
              >
                <span style={{ flex: 1, fontWeight: 700, fontSize: 13 }}>{p.name}</span>
                <span style={{ fontWeight: 800, fontSize: 13, color: val === 'false_start' ? '#f87171' : '#57f287' }}>
                  {val === 'false_start'
                    ? (lang === 'ar' ? 'مبكر!' : 'Early!')
                    : typeof val === 'number'
                      ? `${val} ms`
                      : '—'}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
