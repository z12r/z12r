import React, { useEffect, useState } from 'react';
import { Zap } from 'lucide-react';
import { sfx } from '../lib/sound.js';

const COLORS = [
  { id: 'green', hex: '#22c55e', ar: 'الأخضر', en: 'green' },
  { id: 'blue', hex: '#3b82f6', ar: 'الأزرق', en: 'blue' },
  { id: 'amber', hex: '#f59e0b', ar: 'الأصفر', en: 'yellow' },
  { id: 'red', hex: '#ef4444', ar: 'الأحمر', en: 'red' },
  { id: 'pink', hex: '#ec4899', ar: 'الوردي', en: 'pink' },
  { id: 'purple', hex: '#a855f7', ar: 'البنفسجي', en: 'purple' },
];

export default function ReactionArenaGame({ socket, room, myId, lang }) {
  const gs = room.gameState;
  const myTime = gs.times?.[myId];
  const times = gs.times || {};
  const target = COLORS.find((color) => color.id === gs.targetColor) || COLORS[0];
  const [decoyColorId, setDecoyColorId] = useState('red');
  const decoy = COLORS.find((color) => color.id === decoyColorId) || COLORS[3];

  useEffect(() => {
    if (gs.subPhase === 'go') sfx.go();
  }, [gs.subPhase, gs.round]);

  useEffect(() => {
    if (gs.subPhase !== 'waiting') return undefined;
    const interval = setInterval(() => {
      setDecoyColorId((current) => {
        const options = COLORS.filter((color) => color.id !== current);
        return options[Math.floor(Math.random() * options.length)].id;
      });
    }, 320);
    return () => clearInterval(interval);
  }, [gs.subPhase, gs.round]);

  const padState = gs.subPhase === 'round_end' || myTime !== undefined
    ? 'done'
    : gs.subPhase === 'go' ? 'go' : 'waiting';
  const padColor = gs.subPhase === 'go' ? target : decoy;

  const handleTap = (colorId) => (event) => {
    event?.preventDefault();
    if (gs.subPhase === 'round_end' || myTime !== undefined || gs.spectating) return;
    if (gs.subPhase === 'waiting' || colorId !== gs.targetColor) sfx.wrong();
    else sfx.correct();
    socket.emit('reaction:tap', { color: colorId });
  };

  const revealTarget = gs.subPhase === 'go' || gs.subPhase === 'round_end';
  const targetLabel = revealTarget ? (lang === 'ar' ? target.ar : target.en) : '';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="game-topbar">
        <span className="pill">
          <Zap size={14} /> {lang === 'ar' ? `جولة ${gs.round} / ${gs.totalRounds}` : `Round ${gs.round} / ${gs.totalRounds}`}
        </span>
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          {revealTarget
            ? (lang === 'ar' ? `استهدف اللون ${targetLabel} — لا تنخدع بالألوان!` : `Target ${targetLabel} — ignore the decoys!`)
            : (lang === 'ar' ? 'استعد... اللون المطلوب يظهر مع الإشارة!' : 'Get ready... the target color appears on the signal!')}
        </span>
      </div>

      <button
        className={`reaction-pad ${padState}`}
        onPointerDown={handleTap(padColor.id)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (!event.repeat) handleTap(padColor.id)(event);
          }
        }}
        disabled={gs.subPhase === 'round_end' || myTime !== undefined || gs.spectating}
        style={{ touchAction: 'manipulation', background: `linear-gradient(135deg, ${padColor.hex}, ${padColor.hex}bb)` }}
        aria-label={lang === 'ar' ? `اللون الظاهر ${padColor.ar}` : `Visible color ${padColor.en}`}
      >
        {myTime === 'false_start' ? (
          <>
            <span>⚠️ {lang === 'ar' ? 'ضغطت قبل الإشارة!' : 'False start!'}</span>
            <span className="reaction-hint">{lang === 'ar' ? 'تنتظر الجولة التالية' : 'Wait for the next round'}</span>
          </>
        ) : myTime === 'wrong_color' ? (
          <>
            <span>🎭 {lang === 'ar' ? 'لون خاطئ!' : 'Wrong color!'}</span>
            <span className="reaction-hint">{lang === 'ar' ? `اللون المطلوب: ${targetLabel}` : `Target: ${targetLabel}`}</span>
          </>
        ) : typeof myTime === 'number' ? (
          <>
            <span>⚡ {myTime} ms</span>
            <span className="reaction-hint">{lang === 'ar' ? 'بانتظار بقية اللاعبين...' : 'Waiting for other players...'}</span>
          </>
        ) : gs.subPhase === 'waiting' ? (
          <>
            <span>{lang === 'ar' ? 'انتظر الإشارة!' : 'Wait for the signal!'}</span>
            <span className="reaction-hint">{lang === 'ar' ? 'الألوان المتغيرة خدعة — لا تضغط بعد.' : 'Flashing colors are decoys — do not tap yet.'}</span>
          </>
        ) : gs.subPhase === 'go' ? (
          <>
            <span>🚀 {lang === 'ar' ? `اضغط ${targetLabel} الآن!` : `Tap ${targetLabel} now!`}</span>
          </>
        ) : (
          <span>{lang === 'ar' ? 'تجهّز للجولة التالية...' : 'Get ready for the next round...'}</span>
        )}
      </button>

      <div className="reaction-color-grid" aria-label={lang === 'ar' ? 'اختر اللون' : 'Choose a color'}>
        {COLORS.map((color) => (
          <button
            key={color.id}
            className={`reaction-color-btn ${revealTarget && color.id === gs.targetColor ? 'target' : ''}`}
            style={{ '--reaction-color': color.hex }}
            onPointerDown={handleTap(color.id)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                if (!event.repeat) handleTap(color.id)(event);
              }
            }}
            disabled={gs.subPhase === 'round_end' || myTime !== undefined || gs.spectating}
            aria-label={lang === 'ar' ? color.ar : color.en}
            title={lang === 'ar' ? color.ar : color.en}
          >
            <span>{lang === 'ar' ? color.ar : color.en}</span>
          </button>
        ))}
      </div>

      <div className="panel" style={{ padding: 14 }}>
        <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--text-muted)', marginBottom: 10 }}>
          {lang === 'ar' ? 'نتائج هذه الجولة' : 'Round Results'}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 8 }}>
          {room.players.filter((player) => !gs.participantIds?.length || gs.participantIds.includes(player.id)).map((player) => {
            const value = times[player.id];
            const isWinner = gs.roundWinnerId === player.id;
            return (
              <div
                key={player.id}
                className="player-row"
                style={{
                  borderColor: isWinner ? '#57f287' : 'var(--border)',
                  background: isWinner ? 'rgba(35,165,90,0.16)' : 'var(--bg-surface)',
                }}
              >
                <span style={{ flex: 1, fontWeight: 700, fontSize: 13 }}>{player.name}</span>
                <span style={{ fontWeight: 800, fontSize: 13, color: typeof value === 'number' ? '#57f287' : '#f87171' }}>
                  {value === 'false_start'
                    ? (lang === 'ar' ? 'ضغط مبكر' : 'Early')
                    : value === 'wrong_color'
                      ? (lang === 'ar' ? 'لون خاطئ' : 'Wrong color')
                      : typeof value === 'number' ? `${value} ms` : '—'}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
