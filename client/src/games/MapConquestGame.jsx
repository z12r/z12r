import React, { useEffect, useMemo, useState } from 'react';
import { sfx } from '../lib/sound.js';

const DICE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

export function MapConquestGame({ socket, room, myId, lang, timeLeft }) {
  const gs = room.gameState;
  const ar = lang === 'ar';
  const [selected, setSelected] = useState(null);
  const [moveCount, setMoveCount] = useState(1);
  const [fortifyCount, setFortifyCount] = useState(1);
  const [fortifyTarget, setFortifyTarget] = useState(null);

  const playersById = useMemo(() => {
    const map = {};
    for (const p of room.players || []) map[p.id] = p;
    return map;
  }, [room.players]);
  const nameOf = (id) => playersById[id]?.name || (ar ? 'لاعب' : 'Player');
  const colorOf = (id) => playersById[id]?.color || '#64748b';
  const myTurn = gs.turnId === myId && !gs.spectating;
  const pending = gs.pendingMove;

  // Reset local selection whenever the turn/phase changes.
  useEffect(() => {
    setSelected(null);
    setFortifyTarget(null);
    setFortifyCount(1);
  }, [gs.turnId, gs.subPhase]);

  useEffect(() => {
    if (pending) setMoveCount(pending.min);
  }, [pending?.from, pending?.to, pending?.min]);

  useEffect(() => {
    if (!gs.lastBattle) return;
    if (gs.lastBattle.conquered) sfx.treasure();
    else sfx.bomb();
  }, [gs.lastBattle?.id]);

  const territoryStats = (id) => {
    const mine = gs.territories.filter((t) => t.ownerId === id);
    return { count: mine.length, armies: mine.reduce((sum, t) => sum + t.armies, 0) };
  };

  const validTargets = useMemo(() => {
    if (selected === null || !myTurn || pending) return new Set();
    const from = gs.territories[selected];
    if (!from || from.ownerId !== myId) return new Set();
    if (gs.subPhase === 'attack' && from.armies >= 2) {
      return new Set((gs.adjacency[selected] || []).filter((n) => gs.territories[n].ownerId !== myId));
    }
    if (gs.subPhase === 'fortify' && from.armies > 1) {
      return new Set((gs.adjacency[selected] || []).filter((n) => gs.territories[n].ownerId === myId));
    }
    return new Set();
  }, [selected, myTurn, pending, gs]);

  const tapTerritory = (index) => {
    if (!myTurn || pending) return;
    const terr = gs.territories[index];
    sfx.click();
    if (gs.subPhase === 'reinforce') {
      if (terr.ownerId === myId) socket.emit('map:reinforce', { index, amount: 1 });
      return;
    }
    if (gs.subPhase === 'attack') {
      if (terr.ownerId === myId) {
        setSelected(terr.armies >= 2 ? index : null);
        return;
      }
      if (selected !== null && validTargets.has(index)) {
        socket.emit('map:attack', { from: selected, to: index });
      }
      return;
    }
    if (gs.subPhase === 'fortify') {
      if (selected !== null && validTargets.has(index)) {
        setFortifyTarget(index);
        setFortifyCount(1);
        return;
      }
      if (terr.ownerId === myId) {
        setSelected(terr.armies > 1 ? index : null);
        setFortifyTarget(null);
      }
    }
  };

  const phaseText = () => {
    if (gs.spectating) return ar ? '👀 أنت تشاهد المباراة' : '👀 You are spectating';
    if (!myTurn) {
      return ar
        ? `⏳ دور ${nameOf(gs.turnId)}${playersById[gs.turnId]?.isBot ? ' (بوت)' : ''}...`
        : `⏳ ${nameOf(gs.turnId)}'s turn...`;
    }
    if (pending) return ar ? '🏴 احتللت منطقة! اختر كم جيش تنقل لها' : '🏴 Territory conquered! Choose how many armies to move in';
    if (gs.subPhase === 'reinforce') {
      return ar
        ? `🛡️ دورك — وزّع التعزيزات: باقي ${gs.reinforcementsLeft} (اضغط مناطقك)`
        : `🛡️ Your turn — place reinforcements: ${gs.reinforcementsLeft} left (tap your territories)`;
    }
    if (gs.subPhase === 'attack') {
      return ar
        ? '⚔️ مرحلة الهجوم — اختر منطقتك (جيشين أو أكثر) ثم منطقة عدو مجاورة'
        : '⚔️ Attack phase — pick your territory (2+ armies), then an adjacent enemy';
    }
    return ar
      ? '🧱 مرحلة التحصين — انقل جيوشاً بين منطقتين متجاورتين لك، أو أنهِ دورك'
      : '🧱 Fortify phase — move armies between two adjacent territories, or end your turn';
  };

  const regionController = (region) => {
    const owners = gs.territoriesDef
      .filter((t) => t.region === region.id)
      .map((t) => gs.territories[t.id].ownerId);
    return owners.every((o) => o === owners[0]) ? owners[0] : null;
  };

  const stepper = (value, setValue, min, max) => (
    <div className="map-stepper">
      <button type="button" className="btn btn-ghost" disabled={value <= min}
        onClick={() => { sfx.click(); setValue(Math.max(min, value - 1)); }} aria-label="-">−</button>
      <strong>{value}</strong>
      <button type="button" className="btn btn-ghost" disabled={value >= max}
        onClick={() => { sfx.click(); setValue(Math.min(max, value + 1)); }} aria-label="+">+</button>
    </div>
  );

  return (
    <div className="map-game">
      <div className="panel map-banner">
        <div className="map-banner-main">{phaseText()}</div>
        <div className="map-banner-sub">
          {ar ? `الجولة ${gs.round}/${gs.maxRounds}` : `Round ${gs.round}/${gs.maxRounds}`}
          {timeLeft ? ` • ⏱ ${timeLeft}` : ''}
          {myTurn && gs.subPhase === 'reinforce' && gs.reinforcementBreakdown
            ? (ar
              ? ` • تعزيزاتك: ${gs.reinforcementBreakdown.base} أساسي${gs.reinforcementBreakdown.regionBonus ? ` + ${gs.reinforcementBreakdown.regionBonus} مكافأة مناطق` : ''}`
              : ` • Reinforcements: ${gs.reinforcementBreakdown.base} base${gs.reinforcementBreakdown.regionBonus ? ` + ${gs.reinforcementBreakdown.regionBonus} region bonus` : ''}`)
            : ''}
        </div>
        <div className="map-players">
          {(gs.order || []).map((id) => {
            const stats = territoryStats(id);
            const eliminated = gs.eliminated?.includes(id) || stats.count === 0;
            return (
              <span key={id} className={`map-player-chip ${gs.turnId === id ? 'is-turn' : ''} ${eliminated ? 'is-out' : ''}`}>
                <i style={{ background: colorOf(id) }} />
                {nameOf(id)}{id === myId ? (ar ? ' (أنت)' : ' (you)') : ''}
                {eliminated ? (ar ? ' — طلع 💀' : ' — out 💀') : ` • 🗺️ ${stats.count} • 🪖 ${stats.armies}`}
              </span>
            );
          })}
        </div>
      </div>

      <div className="panel map-panel">
        <div className="map-grid" dir="ltr">
          {gs.territoriesDef.map((def) => {
            const terr = gs.territories[def.id];
            const region = gs.regions.find((r) => r.id === def.region);
            const isSelected = selected === def.id;
            const isTarget = validTargets.has(def.id);
            const mine = terr.ownerId === myId;
            return (
              <button
                key={def.id}
                type="button"
                className={`map-territory ${isSelected ? 'is-selected' : ''} ${isTarget ? 'is-target' : ''}`}
                style={{ background: colorOf(terr.ownerId) }}
                disabled={!myTurn || Boolean(pending)}
                onClick={() => tapTerritory(def.id)}
                aria-label={`${ar ? def.nameAr : def.nameEn} — ${nameOf(terr.ownerId)} — ${terr.armies}`}
              >
                <span className="map-territory-region">{ar ? region?.nameAr : region?.nameEn}</span>
                <span className="map-territory-name">{ar ? def.nameAr : def.nameEn}</span>
                <span className="map-army-badge">🪖 {terr.armies}</span>
                {mine && myTurn && gs.subPhase === 'reinforce' && <span className="map-plus">+1</span>}
              </button>
            );
          })}
        </div>
        <div className="map-regions">
          {gs.regions.map((region) => {
            const controller = regionController(region);
            return (
              <span key={region.id} className="map-region-chip">
                {controller && <i style={{ background: colorOf(controller) }} />}
                {ar ? region.nameAr : region.nameEn} +{region.bonus}
                {controller ? ` — ${nameOf(controller)}` : ''}
              </span>
            );
          })}
        </div>
        <p className="map-help">
          {ar
            ? 'سيطر على مجموعة كاملة (4 مناطق) وتاخذ +2 تعزيز كل دور. الهجوم بالنرد: المهاجم حتى 3 نردات والمدافع حتى نردتين، والتعادل للمدافع. بعد 12 جولة يفوز صاحب أكثر مناطق، وعند التعادل صاحب أكثر جيوش.'
            : 'Hold a full region (4 territories) for +2 reinforcements each turn. Attacker rolls up to 3 dice, defender up to 2, ties go to the defender. After 12 rounds, most territories wins (tie-break: most armies).'}
        </p>
      </div>

      {gs.lastBattle && (
        <div className="panel map-battle" role="status">
          <strong>{ar ? 'آخر معركة' : 'Last battle'}:</strong>{' '}
          {nameOf(gs.lastBattle.attackerId)} {gs.lastBattle.attackerDice.map((d) => DICE[d]).join(' ')}
          {' ⚔️ '}
          {nameOf(gs.lastBattle.defenderId)} {gs.lastBattle.defenderDice.map((d) => DICE[d]).join(' ')}
          {' — '}
          {ar
            ? `خسر المهاجم ${gs.lastBattle.attackerLosses} والمدافع ${gs.lastBattle.defenderLosses}`
            : `Attacker lost ${gs.lastBattle.attackerLosses}, defender lost ${gs.lastBattle.defenderLosses}`}
          {gs.lastBattle.conquered ? (ar ? ' • تم الاحتلال! 🏴' : ' • Conquered! 🏴') : ''}
        </div>
      )}

      {myTurn && pending && (
        <div className="panel map-actions">
          <div style={{ fontWeight: 900 }}>
            {ar
              ? `انقل من «${gs.territoriesDef[pending.from].nameAr}» إلى «${gs.territoriesDef[pending.to].nameAr}»`
              : `Move from ${gs.territoriesDef[pending.from].nameEn} to ${gs.territoriesDef[pending.to].nameEn}`}
          </div>
          {stepper(moveCount, setMoveCount, pending.min, pending.max)}
          <button type="button" className="btn btn-success map-big-btn"
            onClick={() => { sfx.click(); socket.emit('map:move', { count: moveCount }); }}>
            {ar ? `تأكيد النقل (${moveCount})` : `Confirm move (${moveCount})`}
          </button>
        </div>
      )}

      {myTurn && !pending && gs.subPhase === 'attack' && (
        <div className="panel map-actions">
          <button type="button" className="btn btn-primary map-big-btn"
            onClick={() => { sfx.click(); socket.emit('map:end_attack'); }}>
            {ar ? 'إنهاء الهجوم ← التحصين' : 'End attack → Fortify'}
          </button>
        </div>
      )}

      {myTurn && !pending && gs.subPhase === 'fortify' && (
        <div className="panel map-actions">
          {selected !== null && fortifyTarget !== null ? (
            <>
              <div style={{ fontWeight: 900 }}>
                {ar
                  ? `انقل من «${gs.territoriesDef[selected].nameAr}» إلى «${gs.territoriesDef[fortifyTarget].nameAr}»`
                  : `Move from ${gs.territoriesDef[selected].nameEn} to ${gs.territoriesDef[fortifyTarget].nameEn}`}
              </div>
              {stepper(fortifyCount, setFortifyCount, 1, Math.max(1, gs.territories[selected].armies - 1))}
              <button type="button" className="btn btn-success map-big-btn"
                onClick={() => {
                  sfx.click();
                  socket.emit('map:fortify', { from: selected, to: fortifyTarget, count: fortifyCount });
                }}>
                {ar ? `تحصين ونقل (${fortifyCount}) — ينهي الدور` : `Fortify (${fortifyCount}) — ends turn`}
              </button>
            </>
          ) : (
            <div style={{ fontWeight: 800 }}>
              {ar ? 'اختر منطقة لك فيها جيشين أو أكثر، ثم منطقة مجاورة لك.' : 'Pick your territory with 2+ armies, then an adjacent one of yours.'}
            </div>
          )}
          <button type="button" className="btn btn-ghost map-big-btn"
            onClick={() => { sfx.click(); socket.emit('map:end_turn'); }}>
            {ar ? 'إنهاء الدور بدون تحصين' : 'End turn without fortifying'}
          </button>
        </div>
      )}
    </div>
  );
}
