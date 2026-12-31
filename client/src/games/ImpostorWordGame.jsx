import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Mic, ShieldAlert, Vote } from 'lucide-react';
import { sfx } from '../lib/sound.js';

export default function ImpostorWordGame({ socket, room, myId, lang, timeLeft }) {
  const gs = room.gameState;
  const [hideCard, setHideCard] = useState(false);
  const [clueInput, setClueInput] = useState('');
  const [finalGuess, setFinalGuess] = useState('');
  const isHost = room.hostId === myId;

  useEffect(() => {
    setClueInput('');
    setFinalGuess('');
    setHideCard(false);
  }, [gs.round, gs.subPhase]);
  const myClueSubmitted = Boolean(gs.clues?.[myId]);

  const sendClue = (text) => {
    const val = String(text || clueInput).trim();
    if (!val) return;
    sfx.click();
    socket.emit('impostor:clue', { clue: val });
    setClueInput('');
  };

  const impostorPlayer = room.players.find((p) => p.id === gs.impostorId);

  if (gs.spectating) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="panel" style={{ textAlign: 'center', padding: 24 }}>
          <div style={{ fontSize: 20, fontWeight: 900, marginBottom: 8 }}>
            {lang === 'ar' ? '👀 أنت تشاهد المباراة' : '👀 You are spectating'}
          </div>
          <div style={{ opacity: 0.85, fontWeight: 700 }}>
            {lang === 'ar'
              ? `جولة ${gs.round} / ${gs.totalRounds} — بتدخل اللعب من المباراة الجاية`
              : `Round ${gs.round} / ${gs.totalRounds} — you will play from the next match`}
          </div>
          {gs.subPhase === 'round_end' && (
            <div style={{ marginTop: 12, fontWeight: 900 }}>
              {lang === 'ar'
                ? `الجاسوس كان: ${impostorPlayer?.name || ''} • الكلمة السرية: ${gs.secretWord?.ar || ''}`
                : `Impostor: ${impostorPlayer?.name || ''} • Secret word: ${gs.secretWord?.en || ''}`}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="game-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="pill">
            {lang === 'ar' ? `جولة ${gs.round} / ${gs.totalRounds}` : `Round ${gs.round} / ${gs.totalRounds}`}
          </span>
          <span className="pill" style={{ background: 'rgba(239,68,68,0.16)', color: '#fca5a5' }}>
            {lang === 'ar' ? `التصنيف: ${gs.category?.ar}` : `Category: ${gs.category?.en}`}
          </span>
        </div>
        <span className="timer-pill">⏱ {timeLeft}s</span>
      </div>

      {/* Private Secret Role Card */}
      <div
        className="panel"
        style={{
          borderColor: gs.isImpostor ? 'rgba(239,68,68,0.5)' : 'rgba(35,165,90,0.45)',
          background: gs.isImpostor
            ? 'linear-gradient(135deg, rgba(239,68,68,0.18), rgba(30,34,51,0.95))'
            : 'linear-gradient(135deg, rgba(35,165,90,0.15), rgba(30,34,51,0.95))',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <span style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--text-muted)' }}>
            {lang === 'ar' ? 'بطاقتك السرية (تظهر لك وحدك)' : 'Your Secret Card (Private)'}
          </span>
          <button className="btn btn-ghost btn-sm" onClick={() => setHideCard((v) => !v)}>
            {hideCard ? <Eye size={14} /> : <EyeOff size={14} />}
            {hideCard ? (lang === 'ar' ? 'إظهار' : 'Show') : (lang === 'ar' ? 'إخفاء' : 'Hide')}
          </button>
        </div>

        {hideCard ? (
          <div style={{ textAlign: 'center', padding: '14px 0', color: 'var(--text-muted)', fontWeight: 700 }}>
            {lang === 'ar' ? 'تم إخفاء البطاقة لحماية دورك أثناء مشاركة الشاشة' : 'Card hidden for screen-share privacy'}
          </div>
        ) : gs.isImpostor ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <ShieldAlert size={36} color="#f87171" />
            <div>
              <div style={{ fontSize: 20, fontWeight: 900, color: '#fca5a5' }}>
                {lang === 'ar' ? 'أنت الجاسوس! 🕵️' : 'You are the IMPOSTOR! 🕵️'}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                {lang === 'ar'
                  ? `حاول التمويه بتلميح يناسب تصنيف «${gs.category?.ar}» دون أن يكتشفوك!`
                  : `Blend in with a clue for "${gs.category?.en}" without getting caught!`}
              </div>
            </div>
          </div>
        ) : (
          <div>
            <div style={{ fontSize: 12.5, color: '#86efac', fontWeight: 700 }}>
              {lang === 'ar' ? 'أنت من الفريق — الكلمة السرية هي:' : 'You are a Citizen — Secret Word:'}
            </div>
            <div style={{ fontSize: 28, fontWeight: 900, color: '#fff', marginTop: 4 }}>
              {lang === 'ar' ? gs.secretWord?.ar : gs.secretWord?.en}
            </div>
          </div>
        )}
      </div>

      {/* Phase 1: Clues */}
      {gs.subPhase === 'clues' && (
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h3>{lang === 'ar' ? 'مرحلة التلميحات' : 'Clue Phase'}</h3>
            {isHost && (
              <button className="btn btn-primary btn-sm" onClick={() => socket.emit('impostor:start_voting')}>
                <Vote size={15} /> {lang === 'ar' ? 'الانتقال للتصويت الآن' : 'Move to Voting'}
              </button>
            )}
          </div>

          {!myClueSubmitted && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                className="input"
                style={{ flex: 1, minWidth: 180 }}
                value={clueInput}
                onChange={(e) => setClueInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendClue()}
                placeholder={lang === 'ar' ? 'اكتب تلميحاً ذكياً من كلمة أو جملة قصيرة...' : 'Type a clever short clue...'}
              />
              <button className="btn btn-primary" onClick={() => sendClue()}>
                {lang === 'ar' ? 'إرسال التلميح' : 'Submit Clue'}
              </button>
              <button
                className="btn btn-ghost"
                onClick={() => sendClue(lang === 'ar' ? '🎙️ تم التلميح صوتياً في المكالمة' : '🎙️ Gave clue in voice chat')}
              >
                <Mic size={15} /> {lang === 'ar' ? 'قلته صوتياً' : 'Spoke in Voice'}
              </button>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
            {room.players.map((p) => (
              <div key={p.id} className="setting-box">
                <div style={{ fontWeight: 800, fontSize: 13 }}>{p.name}</div>
                <div style={{ fontSize: 13, color: gs.clues?.[p.id] ? 'var(--text-main)' : 'var(--text-muted)' }}>
                  {gs.clues?.[p.id] || (lang === 'ar' ? 'يكتب تلميحه...' : 'Thinking of a clue...')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Phase 2: Voting */}
      {gs.subPhase === 'voting' && (
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h3>{lang === 'ar' ? 'صوّت على الشخص الذي تشتبه أنه الجاسوس!' : 'Vote for who you suspect is the Impostor!'}</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 10 }}>
            {room.players.map((p) => {
              const isMe = p.id === myId;
              const selected = gs.myVote === p.id;
              return (
                <button
                  key={p.id}
                  className="setting-box"
                  style={{
                    textAlign: 'start',
                    borderColor: selected ? '#ef4444' : 'var(--border)',
                    background: selected ? 'rgba(239,68,68,0.18)' : 'var(--bg-surface)',
                  }}
                  disabled={isMe || Boolean(gs.myVote)}
                  onClick={() => {
                    sfx.click();
                    socket.emit('impostor:vote', { targetId: p.id });
                  }}
                >
                  <div style={{ fontWeight: 800 }}>{p.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {gs.clues?.[p.id] || '—'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Phase 3: Impostor's Last Chance Guess */}
      {gs.subPhase === 'impostor_guess' && (
        <div className="panel" style={{ textAlign: 'center', padding: 26 }}>
          <h2 style={{ color: '#fbbf24', marginBottom: 8 }}>
            {lang === 'ar'
              ? `تم كشف الجاسوس (${impostorPlayer?.name})!`
              : `Impostor caught (${impostorPlayer?.name})!`}
          </h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
            {lang === 'ar'
              ? 'لديه فرصة أخيرة الآن لتخمين الكلمة السرية وسرقة الفوز!'
              : 'They have one last chance to guess the secret word and steal the win!'}
          </p>
          {gs.isImpostor === true && (
            <div style={{ display: 'flex', gap: 8, maxWidth: 420, margin: '0 auto' }}>
              <input
                className="input"
                value={finalGuess}
                onChange={(e) => setFinalGuess(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && finalGuess.trim()) socket.emit('impostor:guess', { guess: finalGuess.trim() }); }}
                placeholder={lang === 'ar' ? 'اكتب تخمينك للكلمة السرية...' : 'Type your guess for the word...'}
              />
              <button className="btn btn-primary" onClick={() => { if (finalGuess.trim()) { socket.emit('impostor:guess', { guess: finalGuess.trim() }); setFinalGuess(''); } }}>
                {lang === 'ar' ? 'تخمين' : 'Guess'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Phase 4: Round End Reveal */}
      {gs.subPhase === 'round_end' && (
        <div className="panel" style={{ textAlign: 'center', padding: 26 }}>
          <h2 style={{ fontSize: 24, marginBottom: 8, color: gs.roundOutcome === 'citizens' ? '#57f287' : '#f87171' }}>
            {gs.roundOutcome === 'citizens'
              ? lang === 'ar' ? '🎉 فاز الفريق وكشفوا الجاسوس!' : '🎉 Citizens win!'
              : gs.roundOutcome === 'impostor_guessed'
                ? lang === 'ar' ? '🕵️ الجاسوس خمّن الكلمة وسرق الفوز!' : '🕵️ Impostor guessed the word and won!'
                : lang === 'ar' ? '🕵️ نجا الجاسوس وفاز بالجولة!' : '🕵️ Impostor escaped and won!'}
          </h2>
          <p style={{ fontSize: 15 }}>
            {lang === 'ar'
              ? `الجاسوس كان: ${impostorPlayer?.name} • الكلمة السرية: ${gs.secretWord?.ar}`
              : `Impostor: ${impostorPlayer?.name} • Secret Word: ${gs.secretWord?.en}`}
          </p>
        </div>
      )}
    </div>
  );
}
