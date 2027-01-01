import React, { useEffect, useState } from 'react';
import { sfx } from '../lib/sound.js';

const nameOf = (room, id) => room.players.find((p) => p.id === id)?.name || '';
const ar = (lang) => lang === 'ar';

function TopBar({ gs, lang, children }) {
  return (
    <div className="game-topbar">
      <span className="pill">
        {gs.totalRounds > 0
          ? (ar(lang) ? `جولة ${gs.round} / ${gs.totalRounds}` : `Round ${gs.round} / ${gs.totalRounds}`)
          : (ar(lang) ? `المستوى ${gs.round}` : `Level ${gs.round}`)}
      </span>
      <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{children}</span>
    </div>
  );
}

function GuessForm({ onSubmit, placeholder, disabled, buttonLabel, numeric = false }) {
  const [value, setValue] = useState('');
  return (
    <form
      style={{ display: 'flex', gap: 8 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!value.trim()) return;
        onSubmit(value.trim());
        setValue('');
      }}
    >
      <input
        className="input"
        style={{ flex: 1 }}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        inputMode={numeric ? 'numeric' : undefined}
        maxLength={40}
      />
      <button type="submit" className="btn btn-primary" disabled={disabled}>{buttonLabel}</button>
    </form>
  );
}

function WrongGuesses({ gs, room, lang }) {
  if (!gs.wrongGuesses?.length) return null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {gs.wrongGuesses.map((g, i) => (
        <span key={i} className="pill" style={{ opacity: 0.75 }}>
          ❌ {nameOf(room, g.by)}: {g.text}
        </span>
      ))}
    </div>
  );
}

// ---------- فك الشفرة الجماعي ----------
export function CodeBreakerGame({ socket, room, myId, lang }) {
  const gs = room.gameState;
  const [picked, setPicked] = useState([]);
  const colors = gs.colors || [];
  const colorOf = (id) => colors.find((c) => c.id === id);
  const toggle = (id) => {
    if (gs.spectating) return;
    sfx.click();
    // Colors may repeat in a code; tapping appends, tapping a picked slot clears.
    setPicked((cur) => (cur.length < 4 ? [...cur, id] : cur));
  };
  const submit = () => {
    if (picked.length !== 4) return;
    sfx.click();
    socket.emit('code:guess', { colors: picked });
    setPicked([]);
  };
  const dot = (id, size = 34) => (
    <span style={{
      width: size, height: size, borderRadius: '50%', display: 'inline-block',
      background: colorOf(id)?.hex || '#444', border: '2px solid rgba(255,255,255,.35)',
    }} />
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0, width: '100%', maxWidth: '100%' }}>
      <TopBar gs={gs} lang={lang}>
        {ar(lang)
          ? `محاولة ${gs.guesses.length} / ${gs.maxAttempts} — اختاروا 4 ألوان`
          : `Attempt ${gs.guesses.length} / ${gs.maxAttempts} — pick 4 colors`}
      </TopBar>
      {gs.subPhase === 'round_end' ? (
        <div className="panel" style={{ textAlign: 'center', padding: 20 }}>
          <div style={{ fontSize: 20, fontWeight: 900, marginBottom: 10 }}>
            {gs.won ? (ar(lang) ? '🎉 فككتم الشفرة!' : '🎉 Code cracked!') : (ar(lang) ? '🔐 الشفرة كانت:' : '🔐 The code was:')}
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>{(gs.code || []).map((id, i) => <span key={i}>{dot(id, 40)}</span>)}</div>
        </div>
      ) : (
        <>
          <div className="panel card-match-panel" style={{ padding: 12, textAlign: 'center' }}>
            <div dir="ltr" style={{ display: 'flex', gap: 8, justifyContent: 'center', marginBottom: 14, minHeight: 40 }}>
              {[0, 1, 2, 3].map((i) => (
                <button key={i} type="button" aria-label={ar(lang) ? 'مسح الخانة' : 'Clear slot'}
                  disabled={gs.spectating} onClick={() => { sfx.click(); setPicked((cur) => cur.filter((_, j) => j !== i)); }}
                  style={{
                    width: 44, height: 44, borderRadius: '50%', display: 'inline-block', cursor: 'pointer', padding: 0,
                    background: picked[i] ? colorOf(picked[i])?.hex : 'rgba(255,255,255,.08)',
                    border: '2px dashed rgba(255,255,255,.35)',
                  }} />
              ))}
            </div>
            <div dir="ltr" style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
              {colors.map((c) => (
                <button key={c.id} disabled={gs.spectating} onClick={() => toggle(c.id)} aria-label={ar(lang) ? c.ar : c.en}
                  style={{
                    width: 48, height: 48, borderRadius: '50%', background: c.hex, cursor: 'pointer',
                    border: picked.includes(c.id) ? '3px solid #fff' : '3px solid transparent',
                    opacity: 1,
                  }} />
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button className="btn btn-primary" disabled={picked.length !== 4 || gs.spectating} onClick={submit} style={{ padding: '12px 28px', minHeight: 48 }}>
                {ar(lang) ? 'جرّب الشفرة 🔓' : 'Try code 🔓'}
              </button>
              <button className="btn btn-ghost" disabled={picked.length === 0 || gs.spectating}
                onClick={() => { sfx.click(); setPicked([]); }} style={{ padding: '12px 20px', minHeight: 48 }}>
                {ar(lang) ? 'مسح' : 'Clear'}
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {[...gs.guesses].reverse().map((g, i) => (
              <div key={i} className="player-row" style={{ justifyContent: 'space-between' }}>
                <span dir="ltr" style={{ display: 'flex', gap: 5 }}>{g.colors.map((id, j) => <span key={j}>{dot(id, 24)}</span>)}</span>
                <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{nameOf(room, g.by)}</span>
                <span style={{ fontWeight: 800, fontSize: 13 }}>
                  ✅ {g.exact} &nbsp; 🔄 {g.partial}
                </span>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
            {ar(lang) ? '✅ = لون صح في مكانه الصح • 🔄 = لون موجود بس مكانه غلط' : '✅ = right color, right place • 🔄 = right color, wrong place'}
          </div>
        </>
      )}
    </div>
  );
}

// ---------- الصورة المشوشة ----------
export function PixelRevealGame({ socket, room, myId, lang, timeLeft }) {
  const gs = room.gameState;
  const reveal = gs.subPhase === 'round_end';
  const blur = reveal ? 0 : Math.max(2, Math.min(28, timeLeft * 0.95));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <TopBar gs={gs} lang={lang}>
        {ar(lang) ? `⏱ ${timeLeft} ثانية — خمنوا بدري لنقاط أكثر` : `⏱ ${timeLeft}s — guess early for more points`}
      </TopBar>
      <div style={{
        borderRadius: 20, padding: 28, textAlign: 'center',
        background: gs.modifier?.bg || '#171038', overflow: 'hidden',
      }}>
        <div className="pixel-emoji" style={{
          fontSize: 130, lineHeight: 1.15,
          '--pixel-blur': `${blur}px`,
          filter: `blur(${blur}px) saturate(1.4)`,
          transform: gs.flip ? 'scaleX(-1)' : 'none',
        }}>{(gs.emoji || '').repeat(gs.sceneCount || 1)}</div>
        <div style={{ fontWeight: 800, color: '#fff' }}>
          {ar(lang) ? gs.modifier?.ar : gs.modifier?.en}
        </div>
      </div>
      {reveal ? (
        <div className="panel" style={{ textAlign: 'center', padding: 16, fontSize: 19, fontWeight: 900 }}>
          {gs.guessedBy
            ? `🎉 ${nameOf(room, gs.guessedBy)} ${ar(lang) ? 'خمّنها:' : 'guessed it:'} ${ar(lang) ? gs.answer?.ar : gs.answer?.en}`
            : `${ar(lang) ? 'انتهى الوقت! كانت:' : 'Time up! It was:'} ${ar(lang) ? gs.answer?.ar : gs.answer?.en}`}
        </div>
      ) : (
        <GuessForm
          disabled={gs.spectating}
          placeholder={ar(lang) ? 'وش الصورة؟ اكتب تخمينك...' : 'What is it? Type your guess...'}
          buttonLabel={ar(lang) ? 'خمّن' : 'Guess'}
          onSubmit={(text) => socket.emit('pixel:guess', { text })}
        />
      )}
      <WrongGuesses gs={gs} room={room} lang={lang} />
    </div>
  );
}

// ---------- سلسلة الكلمات ----------
export function WordChainGame({ socket, room, myId, lang, timeLeft }) {
  const gs = room.gameState;
  const myTurn = gs.currentPlayerId === myId && gs.subPhase === 'playing' && !gs.spectating;
  const lastWord = gs.chain[gs.chain.length - 1]?.word || '';
  const needLetter = (() => {
    const last = lastWord.replace(/[ً-ٰٟ]/g, '').slice(-1);
    return { 'ء': 'ا', 'ئ': 'ي', 'ؤ': 'و', 'ة': 'ه', 'ى': 'ي' }[last] || last;
  })();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <TopBar gs={gs} lang={lang}>
        {ar(lang) ? `السلسلة: ${gs.chain.length} كلمة • ⏱ ${timeLeft}` : `Chain: ${gs.chain.length} words • ⏱ ${timeLeft}`}
      </TopBar>
      <div className="panel" style={{ padding: 16, textAlign: 'center' }}>
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          {gs.subPhase === 'round_end'
            ? (ar(lang) ? 'انتهت السلسلة!' : 'Chain ended!')
            : myTurn
              ? (ar(lang) ? `دورك! كلمة تبدأ بحرف «${needLetter}» — آخر كلمة:` : `Your turn! Start with “${needLetter}” — last word:`)
              : `${ar(lang) ? 'دور' : 'Turn:'} ${nameOf(room, gs.currentPlayerId)}`}
        </div>
        <div style={{ fontSize: 34, fontWeight: 900, margin: '6px 0' }}>{lastWord}</div>
        {gs.notice && gs.notice.userId === myId && (
          <div style={{ color: '#fca5a5', fontSize: 13, fontWeight: 700 }}>
            {ar(lang) ? gs.notice.ar : gs.notice.en}
          </div>
        )}
      </div>
      {gs.subPhase === 'playing' && (
        <GuessForm
          placeholder={myTurn ? (ar(lang) ? 'اكتب كلمتك...' : 'Your word...') : (ar(lang) ? 'انتظر دورك...' : 'Wait your turn...')}
          buttonLabel={ar(lang) ? 'أرسل' : 'Send'}
          disabled={!myTurn}
          onSubmit={(text) => socket.emit('chain:word', { text })}
        />
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {gs.chain.map((item, i) => (
          <span key={i} className="pill" style={i === gs.chain.length - 1 ? { borderColor: '#a78bfa', fontWeight: 900 } : undefined}>
            {item.word}{item.by ? ` · ${nameOf(room, item.by)}` : ''}
          </span>
        ))}
      </div>
    </div>
  );
}

// ---------- الذاكرة الجماعية ----------
const MEMORY_PADS = [
  { hex: '#ef4444', ar: 'أحمر', en: 'Red' },
  { hex: '#3b82f6', ar: 'أزرق', en: 'Blue' },
  { hex: '#22c55e', ar: 'أخضر', en: 'Green' },
  { hex: '#eab308', ar: 'أصفر', en: 'Yellow' },
];

export function MemorySequenceGame({ socket, room, myId, lang, timeLeft }) {
  const gs = room.gameState;
  const [flash, setFlash] = useState(-1);
  const sequenceKey = `${gs.round}-${gs.subPhase}`;

  useEffect(() => {
    if (gs.subPhase !== 'showing' || !gs.sequence?.length) return undefined;
    let i = 0;
    const timers = [];
    setFlash(-1);
    const start = setTimeout(() => {
      const interval = setInterval(() => {
        if (i >= gs.sequence.length) {
          clearInterval(interval);
          setFlash(-1);
          return;
        }
        setFlash(gs.sequence[i]);
        sfx.click();
        i += 1;
        timers.push(setTimeout(() => setFlash(-1), 380));
      }, 650);
      timers.push(interval);
    }, 500);
    timers.push(start);
    return () => {
      for (const t of timers) { clearTimeout(t); clearInterval(t); }
      setFlash(-1);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sequenceKey]);

  useEffect(() => {
    if (gs.lastPressed) {
      setFlash(gs.lastPressed.pad);
      const t = setTimeout(() => setFlash(-1), 300);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [gs.lastPressed?.ts]);

  const myTurn = gs.subPhase === 'input' && gs.currentPlayerId === myId && !gs.spectating;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <TopBar gs={gs} lang={lang}>
        {gs.subPhase === 'showing'
          ? (ar(lang) ? '👀 راقبوا التسلسل...' : '👀 Watch the sequence...')
          : gs.subPhase === 'input'
            ? `${ar(lang) ? 'الضغطة' : 'Press'} ${gs.pressIndex + 1}/${gs.sequenceLength} • ${myTurn ? (ar(lang) ? 'دورك!' : 'Your turn!') : `${ar(lang) ? 'دور' : 'Turn:'} ${nameOf(room, gs.currentPlayerId)}`} • ⏱ ${timeLeft}`
            : gs.failed
              ? (ar(lang) ? '💥 غلطة! انتهت اللعبة' : '💥 Mistake! Game over')
              : (ar(lang) ? '✅ أحسنتم! المستوى اللي بعده...' : '✅ Nice! Next level...')}
      </TopBar>
      <div dir="ltr" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, maxWidth: 420, margin: '0 auto', width: '100%' }}>
        {MEMORY_PADS.map((pad, i) => (
          <button
            key={i}
            aria-label={ar(lang) ? pad.ar : pad.en}
            disabled={!myTurn}
            onClick={() => { sfx.click(); socket.emit('memory:press', { pad: i }); }}
            style={{
              height: 130, borderRadius: 22, cursor: myTurn ? 'pointer' : 'default',
              background: pad.hex,
              opacity: flash === i ? 1 : 0.38,
              border: flash === i ? '4px solid #fff' : '4px solid transparent',
              color: '#fff', fontWeight: 900, fontSize: 17,
            }}
          >
            {ar(lang) ? pad.ar : pad.en}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- خمّن السعر ----------
export function GuessPriceGame({ socket, room, myId, lang, timeLeft }) {
  const gs = room.gameState;
  const reveal = gs.subPhase === 'round_end';
  const guessed = gs.myGuess !== null && gs.myGuess !== undefined;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <TopBar gs={gs} lang={lang}>
        {ar(lang) ? `⏱ ${timeLeft} ثانية • خمّن ${gs.guessedIds.length}/${(gs.participantIds || room.players).length}` : `⏱ ${timeLeft}s • guessed ${gs.guessedIds.length}`}
      </TopBar>
      <div className="panel" style={{ padding: 24, textAlign: 'center' }}>
        <div style={{ fontSize: 90, lineHeight: 1.2 }}>{gs.product?.emoji}</div>
        <div style={{ fontSize: 22, fontWeight: 900 }}>{ar(lang) ? gs.product?.ar : gs.product?.en}</div>
        {reveal && (
          <div style={{ fontSize: 19, fontWeight: 900, color: '#57f287', marginTop: 8 }}>
            {ar(lang) ? 'السعر الحقيقي:' : 'Real price:'} {gs.price?.toLocaleString()} {ar(lang) ? 'ر.س' : 'SAR'}
          </div>
        )}
      </div>
      {!reveal && !guessed && !gs.spectating && (
        <GuessForm
          numeric
          placeholder={ar(lang) ? 'خمّن السعر بالريال...' : 'Guess the price in SAR...'}
          buttonLabel={ar(lang) ? 'خمّن 💰' : 'Guess 💰'}
          onSubmit={(text) => socket.emit('price:guess', { value: Number(text.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^\d]/g, '')) })}
        />
      )}
      {!reveal && guessed && (
        <div className="panel" style={{ textAlign: 'center', padding: 14, fontWeight: 800 }}>
          ✅ {ar(lang) ? `تخمينك: ${gs.myGuess.toLocaleString()} ر.س — بانتظار الباقين` : `Your guess: ${gs.myGuess.toLocaleString()} SAR — waiting`}
        </div>
      )}
      {reveal && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {Object.entries(gs.guesses)
            .sort((a, b) => Math.abs(a[1] - gs.price) - Math.abs(b[1] - gs.price))
            .map(([uid, guess]) => (
              <div key={uid} className="player-row" style={{ justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700 }}>{nameOf(room, uid)}</span>
                <span>{guess.toLocaleString()} {ar(lang) ? 'ر.س' : 'SAR'}</span>
                <span style={{ fontWeight: 900, color: '#57f287' }}>+{gs.roundGains[uid] || 0}</span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

// ---------- من أنا؟ ----------
export function WhoAmIGame({ socket, room, myId, lang, timeLeft }) {
  const gs = room.gameState;
  const reveal = gs.subPhase === 'round_end';
  const clues = ar(lang) ? gs.cluesAr : gs.cluesEn;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <TopBar gs={gs} lang={lang}>
        {ar(lang) ? `⏱ ${timeLeft} ثانية • تلميح ${gs.cluesShown}/3` : `⏱ ${timeLeft}s • clue ${gs.cluesShown}/3`}
      </TopBar>
      <div className="panel" style={{ padding: 20, textAlign: 'center' }}>
        <div style={{ fontSize: 64 }}>{reveal ? '🎭' : '❓'}</div>
        {reveal ? (
          <div style={{ fontSize: 22, fontWeight: 900 }}>
            {gs.guessedBy ? `🎉 ${nameOf(room, gs.guessedBy)} ${ar(lang) ? 'عرفها:' : 'got it:'} ` : `${ar(lang) ? 'انتهى الوقت! كانت:' : 'Time up! It was:'} `}
            {ar(lang) ? gs.answer?.ar : gs.answer?.en}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
            {(clues || []).map((clue, i) => (
              <div key={i} className="pill" style={{ justifyContent: 'center', padding: '10px 14px', fontSize: 15 }}>
                💡 {clue}
              </div>
            ))}
          </div>
        )}
      </div>
      {!reveal && (
        <GuessForm
          disabled={gs.spectating}
          placeholder={ar(lang) ? 'من أنا؟ اكتب تخمينك...' : 'Who am I? Type your guess...'}
          buttonLabel={ar(lang) ? 'خمّن' : 'Guess'}
          onSubmit={(text) => socket.emit('who:guess', { text })}
        />
      )}
      <WrongGuesses gs={gs} room={room} lang={lang} />
    </div>
  );
}

// ---------- الكنز المخفي ----------
export function HiddenTreasureGame({ socket, room, myId, lang, timeLeft }) {
  const gs = room.gameState;
  const reveal = gs.subPhase === 'round_end';
  const myTurn = gs.turnId === myId && !reveal && !gs.spectating;
  useEffect(() => {
    if (!gs.lastDig) return;
    if (gs.lastDig.result === 'treasure') sfx.treasure();
    else if (gs.lastDig.result === 'bomb') sfx.bomb();
  }, [gs.lastDig?.index, gs.round]);
  const cellView = (i) => {
    const dug = gs.dug?.[i];
    if (dug?.result === 'treasure') return { label: '💎', bg: 'rgba(245,158,11,.35)' };
    if (dug?.result === 'bomb') return { label: '💣', bg: 'rgba(239,68,68,.35)' };
    if (dug) return { label: dug.hint > 0 ? String(dug.hint) : '·', bg: 'rgba(255,255,255,.06)' };
    if (reveal && gs.treasures?.includes(i)) return { label: '💎', bg: 'rgba(245,158,11,.18)' };
    if (reveal && gs.bombs?.includes(i)) return { label: '💣', bg: 'rgba(239,68,68,.18)' };
    return { label: '⛏️', bg: 'rgba(124,92,255,.22)' };
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <TopBar gs={gs} lang={lang}>
        {ar(lang)
          ? `💎 ${gs.treasuresFound}/${gs.treasuresTotal} • ⛏️ باقي ${gs.digsLeft} حفرة${!reveal && timeLeft ? ` • ⏱ ${timeLeft}` : ''}`
          : `💎 ${gs.treasuresFound}/${gs.treasuresTotal} • ⛏️ ${gs.digsLeft} digs left${!reveal && timeLeft ? ` • ⏱ ${timeLeft}s` : ''}`}
      </TopBar>
      <div className="panel" style={{ padding: 16, textAlign: 'center' }}>
        <div style={{ fontWeight: 900, fontSize: 15, marginBottom: 2 }}>
          {reveal
            ? (gs.treasuresFound >= gs.treasuresTotal
              ? (ar(lang) ? '🎉 جمعتم كل الكنوز!' : '🎉 You found all the treasure!')
              : (ar(lang) ? `انتهت الحفر! جمعتم ${gs.treasuresFound} من ${gs.treasuresTotal} كنوز` : `Out of digs! Found ${gs.treasuresFound}/${gs.treasuresTotal}`))
            : myTurn
              ? (ar(lang) ? '⛏️ دورك! اختر مربعاً واحفر' : '⛏️ Your turn! Pick a cell and dig')
              : (ar(lang) ? `بانتظار ${nameOf(room, gs.turnId)} يحفر...` : `Waiting for ${nameOf(room, gs.turnId)} to dig...`)}
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 12 }}>
          {ar(lang)
            ? 'الرقم في المربع الفاضي = عدد الكنوز حوله. القنبلة تخصم نقاطاً وحفرة إضافية!'
            : 'A number on an empty cell = treasures around it. Bombs cost points and an extra dig!'}
        </div>
        <div style={{
          display: 'grid', gridTemplateColumns: `repeat(${gs.size}, 1fr)`, gap: 6,
          maxWidth: 380, margin: '0 auto', direction: 'ltr',
        }}>
          {Array.from({ length: gs.size * gs.size }, (_, i) => {
            const view = cellView(i);
            const dug = Boolean(gs.dug?.[i]);
            return (
              <button
                key={i}
                disabled={!myTurn || dug}
                onClick={() => { sfx.click(); socket.emit('treasure:dig', { index: i }); }}
                style={{
                  aspectRatio: '1', borderRadius: 10, border: '1px solid rgba(255,255,255,.14)',
                  background: view.bg, fontSize: 20, fontWeight: 900, color: '#fff',
                  cursor: myTurn && !dug ? 'pointer' : 'default', padding: 0,
                }}
                aria-label={`cell ${i + 1}`}
              >
                {view.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ---------- طابق الكروت 🃏 ----------
const SUIT_SYMBOL = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };
const RANK_AR = { A: 'إكا', K: 'شايب', Q: 'بنت', J: 'ولد' };

// Timer tick (every 300ms in TimedGame) re-renders ONLY this wrapper's
// TopBar line. The panel/board below is React.memo with props that keep
// identity between ticks (room object only changes on socket updates),
// so the board/header never repaint or flicker on a tick.
export function CardMatchGame({ socket, room, myId, lang, timeLeft, matchTimeLeft }) {
  const gs = room.gameState;
  const reveal = gs.subPhase === 'round_end';
  const count = gs.cardCount || gs.cards.length;
  // Match clock (host-chosen, طابق الكروت only) ticks in this wrapper's
  // TopBar only — the memo panel/board below never repaints on a tick.
  const matchClock = !reveal && matchTimeLeft !== null && matchTimeLeft !== undefined
    ? ` • ⏰ ${Math.floor(matchTimeLeft / 60)}:${String(matchTimeLeft % 60).padStart(2, '0')}`
    : '';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <TopBar gs={gs} lang={lang}>
        {ar(lang)
          ? `🃏 طابقتم ${gs.pairsFound}/${gs.totalPairs} زوج • ${count} كرت${matchClock}${!reveal && timeLeft ? ` • ⏱ ${timeLeft}` : ''}`
          : `🃏 Matched ${gs.pairsFound}/${gs.totalPairs} pairs • ${count} cards${matchClock}${!reveal && timeLeft ? ` • ⏱ ${timeLeft}s` : ''}`}
      </TopBar>
      <CardMatchPanel socket={socket} room={room} myId={myId} lang={lang} />
    </div>
  );
}

const CardMatchPanel = React.memo(function CardMatchPanel({ socket, room, myId, lang }) {
  const gs = room.gameState;
  const [marking, setMarking] = useState(false);
  const canMark = !gs.spectating && gs.subPhase === 'playing';
  const markers = gs.markers || {};
  const reveal = gs.subPhase === 'round_end';
  const myTurn = gs.turnId === myId && !reveal && !gs.spectating && !gs.lock;
  useEffect(() => {
    if (gs.lastFlip?.result === 'match') sfx.treasure();
  }, [gs.lastFlip?.index, gs.pairsFound]);
  useEffect(() => {
    if (gs.pairsFound === 0 && !gs.lastFlip) setMarking(false);
  }, [gs.pairsFound, gs.lastFlip]);
  const count = gs.cardCount || gs.cards.length;
  // Column count depends ONLY on card count — never on viewport,
  // orientation, or language — so the board is position-for-position
  // identical for every player/spectator (same index = same row/col
  // on laptop, mobile, Arabic RTL, and English). Card size scales via
  // the CSS height cap so the whole board still fits one screen.
  // Pick the column count whose board aspect ratio is closest to a
  // compromise between landscape and portrait, penalizing empty slots
  // in the last row. Deterministic for every count 8-100.
  const cols = (() => {
    let best = 5; let bestScore = Infinity;
    for (let c = 2; c <= Math.min(count, 20); c++) {
      const r = Math.ceil(count / c);
      const ratio = (c * (5 / 7)) / r;
      const waste = c * r - count;
      const score = Math.abs(Math.log(ratio / 1.35)) + (waste / count) * 0.6;
      if (score < bestScore) { bestScore = score; best = c; }
    }
    return best;
  })();
  const rows = Math.ceil(count / cols);
  const boardRatio = (cols * (5 / 7)) / rows; // grid width / grid height
  const pairChips = Object.entries(gs.pairsBy || {})
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => `${nameOf(room, id)}: ${n} 🃏`);
  return (
      <div className="panel card-match-panel" style={{ padding: 16, textAlign: 'center' }}>
        <div className="card-match-title">
          {reveal
            ? (ar(lang) ? '🎉 طابقتم كل الكروت!' : '🎉 All cards matched!')
            : myTurn
              ? (gs.flipped.length === 1
                ? (ar(lang) ? '🃏 اقلب كرتاً ثانياً يطابق الأول' : '🃏 Flip a second card to match the first')
                : (ar(lang) ? '🃏 دورك! اقلب كرتين متطابقين' : '🃏 Your turn! Flip two matching cards'))
              : (ar(lang) ? `بانتظار ${nameOf(room, gs.turnId)} يقلب...` : `Waiting for ${nameOf(room, gs.turnId)} to flip...`)}
        </div>
        <div className="card-match-instruction">
          {ar(lang)
            ? 'الإكا مع الإكا والشايب مع الشايب — نفس الرقم ونفس النوع. طابقت؟ تلعب مرة ثانية! وتذكّر أماكن الكروت اللي انقلبت.'
            : 'Ace with Ace, King with King — same rank and suit. Match and you flip again! Remember where revealed cards were.'}
        </div>
        <div className="card-match-mark-row">
          <button
            type="button"
            className={`btn ${marking ? 'btn-primary' : 'btn-ghost'}`}
            style={{ padding: '6px 14px', fontSize: 13, visibility: canMark ? 'visible' : 'hidden' }}
            aria-pressed={marking}
            tabIndex={canMark ? 0 : -1}
            onClick={() => {
              sfx.click();
              // Turning تأشير OFF also clears my marker immediately.
              if (marking && markers[myId] !== undefined) socket.emit('cards:mark', { index: null });
              setMarking((v) => !v);
            }}
          >
            {ar(lang) ? '👉 تأشير' : '👉 Mark'}
          </button>
        </div>
        <div className="card-match-chips-row">
          {pairChips.map((chip) => <span key={chip} className="pill">{chip}</span>)}
        </div>
        <div className="card-match-grid" dir="ltr" style={{
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          '--cols': cols, '--board-ratio': boardRatio,
        }}>
          {gs.cards.map((card, i) => {
            const faceUp = Boolean(card.face);
            const cardMarkers = Object.entries(markers)
              .filter(([, at]) => at === i)
              .map(([id]) => room.players.find((pl) => pl.id === id))
              .filter(Boolean);
            const red = card.face && (card.face.suit === 'hearts' || card.face.suit === 'diamonds');
            const rankLabel = card.face ? (ar(lang) && RANK_AR[card.face.rank] ? RANK_AR[card.face.rank] : card.face.rank) : '';
            return (
              <button
                key={i}
                type="button"
                className={`baloot-card ${faceUp ? 'face-up' : 'face-down'} ${card.matched ? 'matched' : ''} ${cardMarkers.length ? 'marked' : ''}`}
                style={cardMarkers.length ? { outline: `3px solid ${cardMarkers[0].color || '#facc15'}`, outlineOffset: -3 } : undefined}
                disabled={faceUp || !(myTurn || (marking && canMark))}
                onClick={() => {
                  sfx.click();
                  if (marking && canMark) socket.emit('cards:mark', { index: i });
                  else socket.emit('cards:flip', { index: i });
                }}
                aria-label={faceUp ? `${rankLabel} ${SUIT_SYMBOL[card.face.suit]}` : (ar(lang) ? `كرت مقلوب ${i + 1}` : `face-down card ${i + 1}`)}
              >
                {faceUp ? (
                  <span className="baloot-face" style={{ color: red ? '#dc2626' : '#1e1b4b' }}>
                    <span className="baloot-rank">{rankLabel}</span>
                    <span className="baloot-suit">{SUIT_SYMBOL[card.face.suit]}</span>
                  </span>
                ) : (
                  <span className="baloot-back" aria-hidden="true">🂠</span>
                )}
                {cardMarkers.length > 0 && (
                  <span className="card-marker" aria-hidden="true">
                    {cardMarkers.map((pl) => (
                      <span key={pl.id} className="card-marker-chip" style={{ background: pl.color || '#facc15' }} title={pl.name}>
                        👉{(pl.name || '?').trim().charAt(0)}
                      </span>
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
  );
});
