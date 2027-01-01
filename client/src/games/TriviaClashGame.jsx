import React, { useEffect } from 'react';
import { CheckCircle2, Flame, HelpCircle } from 'lucide-react';
import { sfx } from '../lib/sound.js';

const LETTERS_AR = ['أ', 'ب', 'ج', 'د'];
const LETTERS_EN = ['A', 'B', 'C', 'D'];

export default function TriviaClashGame({ socket, room, myId, lang, timeLeft }) {
  const gs = room.gameState;
  const q = gs.question;

  useEffect(() => {
    if (gs.subPhase === 'reveal') {
      if (gs.roundGains?.[myId] > 0) sfx.correct();
      else sfx.wrong();
    }
  }, [gs.subPhase, gs.round]);

  if (!q || !Array.isArray(q.optionsAr) || !Array.isArray(q.optionsEn)) {
    return <div className="panel" role="alert">{lang === 'ar' ? 'تعذر تحميل السؤال.' : 'Unable to load this question.'}</div>;
  }

  const options = lang === 'ar' ? q.optionsAr : q.optionsEn;
  const letters = lang === 'ar' ? LETTERS_AR : LETTERS_EN;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="game-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="pill">
            {lang === 'ar' ? `سؤال ${gs.round} / ${gs.totalRounds}` : `Question ${gs.round} / ${gs.totalRounds}`}
          </span>
          <span className="pill" style={{ background: 'rgba(88,101,242,0.18)', color: '#a5b4fc' }}>
            {lang === 'ar' ? q.catAr : q.catEn}
          </span>
          {gs.streaks?.[myId] >= 2 && (
            <span className="pill" style={{ background: 'rgba(245,158,11,0.18)', color: '#fbbf24' }}>
              <Flame size={14} /> {gs.streaks[myId]}x
            </span>
          )}
        </div>
        <span className="timer-pill">⏱ {timeLeft}s</span>
      </div>

      <div className="panel" style={{ padding: 26 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 12.5, marginBottom: 10 }}>
          <HelpCircle size={16} />
          {lang === 'ar'
            ? `أجاب ${(gs.answeredIds || []).length} من ${(gs.participantIds || room.players).length} لاعبين`
            : `${(gs.answeredIds || []).length} of ${(gs.participantIds || room.players).length} players answered`}
        </div>

        <h2 style={{ fontSize: 22, lineHeight: 1.45, fontWeight: 800 }}>
          {lang === 'ar' ? q.qAr : q.qEn}
        </h2>

        <div className="trivia-options">
          {options.map((opt, idx) => {
            const isSelected = gs.myAnswer === idx;
            const isCorrect = gs.subPhase === 'reveal' && q.answer === idx;
            const isWrong = gs.subPhase === 'reveal' && isSelected && q.answer !== idx;

            let cls = 'trivia-opt';
            if (isCorrect) cls += ' correct';
            else if (isWrong) cls += ' wrong';
            else if (isSelected) cls += ' selected';

            return (
              <button
                key={idx}
                className={cls}
                disabled={gs.subPhase !== 'question' || gs.myAnswer !== null || gs.spectating}
                onClick={() => {
                  sfx.click();
                  socket.emit('trivia:answer', { option: idx });
                }}
              >
                <span className="opt-letter">{letters[idx]}</span>
                <span style={{ flex: 1 }}>{opt}</span>
                {isCorrect && <CheckCircle2 size={20} />}
              </button>
            );
          })}
        </div>

        {gs.subPhase === 'reveal' && (
          <div
            style={{
              marginTop: 18,
              padding: 14,
              borderRadius: 12,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border)',
              display: 'flex',
              flexWrap: 'wrap',
              gap: 10,
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ fontWeight: 800, fontSize: 14 }}>
              {gs.roundGains?.[myId] > 0
                ? lang === 'ar'
                  ? `🎉 إجابة صحيحة! حصلت على +${gs.roundGains[myId]} نقطة`
                  : `🎉 Correct! You earned +${gs.roundGains[myId]} pts`
                : lang === 'ar'
                  ? 'حظاً أوفر في السؤال القادم!'
                  : 'Better luck on the next question!'}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {room.players.map((p) => (
                <span
                  key={p.id}
                  className="pill"
                  style={{
                    color: gs.roundGains?.[p.id] > 0 ? '#57f287' : 'var(--text-muted)',
                  }}
                >
                  {p.name}: +{gs.roundGains?.[p.id] || 0}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
