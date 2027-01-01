import React, { useEffect, useRef, useState } from 'react';
import { Eraser, Trash2, Undo2, Palette, CheckCircle2 } from 'lucide-react';
import { sfx } from '../lib/sound.js';

const COLORS = ['#111827', '#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#ffffff'];
const SIZES = [3, 6, 12, 20];

function drawStrokeOnCtx(ctx, stroke, w, h) {
  if (!stroke?.points || stroke.points.length < 1) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke.color || '#111827';
  ctx.lineWidth = stroke.size || 5;
  ctx.beginPath();
  const [first, ...rest] = stroke.points;
  ctx.moveTo(first.x * w, first.y * h);
  if (rest.length === 0) {
    ctx.lineTo(first.x * w + 0.5, first.y * h + 0.5);
  } else {
    for (const pt of rest) {
      ctx.lineTo(pt.x * w, pt.y * h);
    }
  }
  ctx.stroke();
  ctx.restore();
}

export default function DrawGuessGame({ socket, room, myId, lang, timeLeft }) {
  const gs = room.gameState;
  const isArtist = gs.artistId === myId;
  const artist = room.players.find((p) => p.id === gs.artistId);
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const currentStrokeRef = useRef(null);
  const lastPreviewAtRef = useRef(0);
  const previewSentCountRef = useRef(0);
  const [drawNotice, setDrawNotice] = useState('');
  const [previewStroke, setPreviewStroke] = useState(null);
  const [guessText, setGuessText] = useState('');

  const [color, setColor] = useState('#111827');
  const [size, setSize] = useState(6);
  const [strokes, setStrokes] = useState(gs.strokes || []);

  useEffect(() => {
    setStrokes(Array.isArray(gs.strokes) ? gs.strokes : []);
    setPreviewStroke(null);
    drawingRef.current = false;
    currentStrokeRef.current = null;
    setGuessText('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gs.round, gs.subPhase]);

  // Merge server strokes without killing the artist's in-progress stroke:
  // every room broadcast carries a fresh strokes array identity.
  useEffect(() => {
    if (!Array.isArray(gs.strokes)) return;
    setStrokes((prev) => {
      const known = new Set(prev.map((s) => s.id));
      const missing = gs.strokes.filter((s) => !known.has(s.id));
      return missing.length ? [...prev, ...missing] : prev;
    });
  }, [gs.strokes]);

  useEffect(() => {
    const onStroke = (stroke) => {
      setStrokes((prev) => [...prev, stroke]);
    };
    const onClear = () => setStrokes([]);
    const onReplace = (next) => setStrokes(Array.isArray(next) ? next : []);
    const onPreview = (stroke) => {
      if (!stroke?.id) return;
      if (stroke.delta) {
        setPreviewStroke((prev) => (prev && prev.id === stroke.id
          ? { ...stroke, points: [...prev.points, ...stroke.points] }
          : { ...stroke, delta: undefined }));
      } else {
        setPreviewStroke(stroke.points?.length ? stroke : null);
      }
    };
    const onDrawError = (err) => {
      if (err?.code === 'stroke_rate_limited' || err?.code === 'invalid_stroke') {
        setDrawNotice(lang === 'ar' ? 'رسمك سريع مرة، خفف شوي عشان يوصل كامل للباقين.' : 'Drawing too fast — slow down so it reaches everyone.');
        setTimeout(() => setDrawNotice(''), 3000);
      }
    };

    socket.on('draw:stroke', onStroke);
    socket.on('draw:clear', onClear);
    socket.on('draw:replace_strokes', onReplace);
    // Optional preview event; old servers ignore it without affecting final strokes.
    socket.on('draw:preview', onPreview);
    socket.on('draw:error', onDrawError);
    return () => {
      socket.off('draw:stroke', onStroke);
      socket.off('draw:clear', onClear);
      socket.off('draw:replace_strokes', onReplace);
      socket.off('draw:preview', onPreview);
      socket.off('draw:error', onDrawError);
    };
  }, [socket, lang]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const s of strokes) {
      drawStrokeOnCtx(ctx, s, canvas.width, canvas.height);
    }
    if (previewStroke) drawStrokeOnCtx(ctx, previewStroke, canvas.width, canvas.height);
  }, [strokes, previewStroke]);

  const getNormPos = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const startDraw = (e) => {
    if (!isArtist || gs.subPhase !== 'drawing') return;
    e.preventDefault();
    drawingRef.current = true;
    const pt = getNormPos(e);
    currentStrokeRef.current = { color, size, points: [pt] };
    previewSentCountRef.current = 0;
    lastPreviewAtRef.current = 0;
    redrawCanvas();
  };

  const redrawCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    strokes.forEach((stroke) => drawStrokeOnCtx(ctx, stroke, canvas.width, canvas.height));
    if (currentStrokeRef.current) drawStrokeOnCtx(ctx, currentStrokeRef.current, canvas.width, canvas.height);
  };

  const moveDraw = (e) => {
    if (!drawingRef.current || !currentStrokeRef.current) return;
    e.preventDefault();
    const pt = getNormPos(e);
    const points = currentStrokeRef.current.points;
    const last = points[points.length - 1];
    // Sample points: skip moves closer than ~0.25% of the canvas so a
    // 120Hz finger does not produce thousands of near-duplicate points.
    if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 0.0025) return;
    points.push(pt);
    // Preview at ~25/s, sending only the new points (delta).
    const now = Date.now();
    if (now - lastPreviewAtRef.current >= 40) {
      lastPreviewAtRef.current = now;
      const deltaPoints = points.slice(previewSentCountRef.current);
      if (deltaPoints.length) {
        previewSentCountRef.current = points.length;
        socket.emit('draw:preview', {
          color: currentStrokeRef.current.color,
          size: currentStrokeRef.current.size,
          points: deltaPoints,
          delta: true,
          id: `${myId}-active`,
        });
      }
    }
    redrawCanvas();
  };

  const endDraw = () => {
    if (!drawingRef.current || !currentStrokeRef.current) return;
    drawingRef.current = false;
    const finished = currentStrokeRef.current;
    currentStrokeRef.current = null;
    setPreviewStroke(null);
    setStrokes((prev) => [...prev, finished]);
    // Send long strokes in overlapping chunks so nothing is dropped.
    const CHUNK = 200;
    if (finished.points.length <= CHUNK) {
      socket.emit('draw:stroke', finished);
    } else {
      for (let i = 0; i < finished.points.length; i += CHUNK - 1) {
        socket.emit('draw:stroke', {
          color: finished.color,
          size: finished.size,
          points: finished.points.slice(i, i + CHUNK),
        });
        if (i + CHUNK >= finished.points.length) break;
      }
    }
  };

  const alreadyGuessed = gs.guessedIds?.includes(myId);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="game-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="pill">
            {lang === 'ar' ? `جولة ${gs.round} / ${gs.totalRounds}` : `Round ${gs.round} / ${gs.totalRounds}`}
          </span>
          <span style={{ fontSize: 13.5, fontWeight: 700 }}>
            {lang === 'ar' ? `الرسّام: ${artist?.name || ''}` : `Artist: ${artist?.name || ''}`}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {gs.subPhase === 'drawing' && (
            <div className="pill" style={{ background: 'rgba(255, 107, 157, 0.16)', borderColor: 'rgba(255, 107, 157, 0.45)', color: '#ffb3cc' }}>
              {gs.word ? (
                <span>
                  {lang === 'ar' ? `الكلمة: ${gs.word.ar} (${gs.word.en})` : `Word: ${gs.word.en} (${gs.word.ar})`}
                </span>
              ) : (
                <span>
                  {lang === 'ar'
                    ? `التصنيف: ${gs.wordMeta?.catAr} • (${gs.wordMeta?.lengthAr} أحرف) — اكتب تخمينك في الدردشة!`
                    : `Category: ${gs.wordMeta?.catEn} • (${gs.wordMeta?.lengthEn} letters) — Type your guess below!`}
                </span>
              )}
            </div>
          )}
          <span className="timer-pill">⏱ {timeLeft}s</span>
        </div>
      </div>

      {gs.subPhase === 'choosing' ? (
        <div className="panel" style={{ textAlign: 'center', padding: 34 }}>
          {isArtist ? (
            <>
              <h2 style={{ marginBottom: 8 }}>
                {lang === 'ar' ? 'اختر الكلمة التي سترسمها!' : 'Choose a word to draw!'}
              </h2>
              <p style={{ color: 'var(--text-muted)', marginBottom: 20, fontSize: 13 }}>
                {lang === 'ar' ? 'باقي اللاعبين سيحاولون تخمين رسمتك' : 'Other players will guess your drawing'}
              </p>
              <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
                {(Array.isArray(gs.wordChoices) ? gs.wordChoices : []).map((w, idx) => (
                  <button
                    key={idx}
                    className="btn btn-primary"
                    style={{ padding: '14px 24px', fontSize: 16 }}
                    onClick={() => {
                      sfx.click();
                      socket.emit('draw:choose_word', { index: idx });
                    }}
                  >
                    {lang === 'ar' ? `${w.ar} (${w.catAr})` : `${w.en} (${w.catEn})`}
                  </button>
                ))}
              </div>
              {(!Array.isArray(gs.wordChoices) || gs.wordChoices.length === 0) && (
                <div role="alert" style={{ color: '#fca5a5', marginTop: 14 }}>
                  {lang === 'ar' ? 'تعذر تحميل خيارات الكلمات.' : 'Word choices are unavailable.'}
                </div>
              )}
            </>
          ) : (
            <div>
              <Palette size={44} style={{ color: '#ff6b9d', marginBottom: 10 }} />
              <h2>
                {lang === 'ar'
                  ? `${artist?.name || 'الرسام'} يختار الكلمة الآن...`
                  : `${artist?.name || 'Artist'} is choosing a word...`}
              </h2>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="canvas-shell">
            <canvas
              ref={canvasRef}
              width={860}
              height={430}
              style={{
                width: '100%',
                height: 'auto',
                display: 'block',
                touchAction: 'none',
                cursor: isArtist && gs.subPhase === 'drawing' ? 'crosshair' : 'default',
              }}
              onPointerDown={startDraw}
              onPointerMove={moveDraw}
              onPointerUp={endDraw}
              onPointerCancel={endDraw}
              onPointerLeave={endDraw}
              onContextMenu={(e) => e.preventDefault()}
            />

            {gs.subPhase === 'round_end' && gs.word && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'rgba(15, 17, 26, 0.82)',
                  display: 'grid',
                  placeItems: 'center',
                  textAlign: 'center',
                  padding: 20,
                }}
              >
                <div>
                  <div style={{ fontSize: 14, color: 'var(--text-muted)', marginBottom: 6 }}>
                    {lang === 'ar' ? 'الكلمة الصحيحة كانت:' : 'The secret word was:'}
                  </div>
                  <div style={{ fontSize: 32, fontWeight: 900, color: '#57f287' }}>
                    {gs.word.ar} — {gs.word.en}
                  </div>
                </div>
              </div>
            )}
          </div>

          {drawNotice && (
            <div role="alert" style={{ color: '#fca5a5', fontSize: 13, fontWeight: 700, textAlign: 'center' }}>{drawNotice}</div>
          )}
          {isArtist && gs.subPhase === 'drawing' ? (
            <div className="draw-toolbar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                {COLORS.map((c) => (
                  <button
                    key={c}
                    className={`color-dot ${color === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => setColor(c)}
                    title={c}
                  />
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {SIZES.map((s) => (
                  <button
                    key={s}
                    className={`chip ${size === s ? 'active' : ''}`}
                    style={{ padding: '4px 10px' }}
                    onClick={() => setSize(s)}
                  >
                    {s}px
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-ghost btn-sm" onClick={() => setColor('#ffffff')}>
                  <Eraser size={15} />
                  {lang === 'ar' ? 'ممحاة' : 'Eraser'}
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => socket.emit('draw:undo')}>
                  <Undo2 size={15} />
                  {lang === 'ar' ? 'تراجع' : 'Undo'}
                </button>
                <button className="btn btn-danger btn-sm" onClick={() => socket.emit('draw:clear')}>
                  <Trash2 size={15} />
                  {lang === 'ar' ? 'مسح' : 'Clear'}
                </button>
              </div>
            </div>
          ) : (
            <div className="draw-toolbar" style={{ justifyContent: 'center' }}>
              {gs.spectating && !alreadyGuessed ? (
                <span style={{ color: '#d8ccff', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
                  👀 {lang === 'ar' ? 'أنت تتفرج على الرسم مباشرة' : 'Watching the drawing live'}
                </span>
              ) : alreadyGuessed ? (
                <span style={{ color: '#57f287', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircle2 size={18} />
                  {lang === 'ar' ? 'أحسنت! لقد خمّنت الكلمة بنجاح.' : 'Awesome! You guessed the word.'}
                </span>
              ) : (
                <form style={{ display: 'flex', gap: 8, width: '100%', maxWidth: 420 }} onSubmit={(e) => { e.preventDefault(); if (!guessText.trim()) return; socket.emit('room:chat', { text: guessText }); setGuessText(''); }}>
                  <input className="input" value={guessText} onChange={(e) => setGuessText(e.target.value)} placeholder={lang === 'ar' ? 'اكتب تخمينك هنا...' : 'Type your guess here...'} maxLength={80} style={{ flex: 1 }} />
                  <button className="btn btn-primary" type="submit">{lang === 'ar' ? 'خمّن' : 'Guess'}</button>
                </form>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
