import {
  GAMES_CATALOG,
  DRAW_WORDS,
  IMPOSTOR_WORDS,
  TRIVIA_QUESTIONS,
  normalizeGuess,
} from './gameData.js';

const AVATAR_COLORS = [
  '#5865F2', '#EB459E', '#FEE75C', '#57F287',
  '#ED4245', '#00B0F4', '#F59E0B', '#A855F7',
];

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
  }

  getOrCreateRoom(roomId) {
    const candidate = typeof roomId === 'string' ? roomId.trim() : '';
    const cleanId = (candidate || 'ZZUE-MAIN').slice(0, 64);
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(cleanId)) return null;
    if (!this.rooms.has(cleanId)) {
      this.rooms.set(cleanId, {
        roomId: cleanId,
        hostId: null,
        players: new Map(),
        selectedGameId: 'draw-guess',
        phase: 'lobby', // lobby | setup | playing | results
        settings: {
          rounds: 5,
          gridSize: 3,
          drawTime: 65,
          withBot: false,
        },
        chat: [],
        gameState: null,
        timers: [],
        lastResults: null,
      });
    }
    return this.rooms.get(cleanId);
  }

  clearTimers(room) {
    for (const t of room.timers) {
      clearTimeout(t);
      clearInterval(t);
    }
    room.timers = [];
  }

  schedule(room, fn, ms) {
    const t = setTimeout(() => {
      room.timers = room.timers.filter((x) => x !== t);
      fn();
    }, ms);
    room.timers.push(t);
    return t;
  }

  addSystemMessage(room, textAr, textEn, extra = {}) {
    room.chat.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      system: true,
      textAr,
      textEn,
      ts: Date.now(),
      ...extra,
    });
    if (room.chat.length > 60) room.chat = room.chat.slice(-60);
  }

  joinRoom(socket, { roomId, user }) {
    const room = this.getOrCreateRoom(roomId);
    if (!room || !user || typeof user.id !== 'string' || !user.id.trim()) {
      return { error: 'Invalid room or authenticated user' };
    }
    const userId = user.id.trim().slice(0, 64);
    const existing = room.players.get(userId);
    if (!existing && room.players.size >= 8) return { error: 'Room is full' };
    const color = existing?.color || AVATAR_COLORS[room.players.size % AVATAR_COLORS.length];

    const player = {
      id: userId,
      socketId: socket.id,
      name: String(user?.name || 'لاعب').slice(0, 24),
      avatar: user?.avatar || null,
      color,
      ready: existing?.ready || false,
      score: existing?.score || 0,
      isBot: false,
      connected: true,
    };

    room.players.set(userId, player);
    socket.join(room.roomId);
    socket.data.roomId = room.roomId;
    socket.data.userId = userId;

    if (!room.hostId || !room.players.has(room.hostId)) {
      room.hostId = userId;
    }

    if (!existing) {
      this.addSystemMessage(
        room,
        `انضم ${player.name} إلى جلسة ZZUE!`,
        `${player.name} joined the ZZUE lobby!`
      );
    }

    this.broadcastRoom(room);
    return { room, player };
  }

  leaveRoom(socket) {
    const { roomId, userId } = socket.data || {};
    if (!roomId || !this.rooms.has(roomId)) return;
    const room = this.rooms.get(roomId);
    const player = room.players.get(userId);
    if (!player) return;

    // Only disconnect if this socket is the active socket for the player
    if (player.socketId !== socket.id) return;

    room.players.delete(userId);
    this.addSystemMessage(
      room,
      `غادر ${player.name} الجلسة.`,
      `${player.name} left the lobby.`
    );

    // Reassign host if needed
    const humans = this.getHumanPlayers(room);
    if (humans.length === 0) {
      this.clearTimers(room);
      this.rooms.delete(roomId);
      return;
    }
    if (room.hostId === userId) {
      room.hostId = humans[0].id;
    }

    // If game is running and lacks enough players, return cleanly to lobby
    if (room.phase === 'playing') {
      const activeCount = this.getActivePlayers(room).length;
      const cat = GAMES_CATALOG.find((g) => g.id === room.selectedGameId);
      if (cat && activeCount < cat.minPlayers) {
        this.clearTimers(room);
        room.phase = 'lobby';
        room.gameState = null;
        this.addSystemMessage(
          room,
          'تمت العودة للّوبي بسبب عدم توفر عدد كافٍ من اللاعبين.',
          'Returned to lobby because there were not enough players.'
        );
      }
    }

    this.broadcastRoom(room);
  }

  getHumanPlayers(room) {
    return [...room.players.values()].filter((p) => !p.isBot);
  }

  getActivePlayers(room) {
    return [...room.players.values()];
  }

  addDemoBot(room, requesterId) {
    if (room.hostId !== requesterId) return;
    const bots = [...room.players.values()].filter((p) => p.isBot);
    if (bots.length >= 3 || room.players.size >= 8) return;
    const botNames = ['بوت ZZUE الذكي', 'بوت الصقر', 'بوت النجم'];
    const botId = `bot-${Date.now()}-${bots.length + 1}`;
    room.players.set(botId, {
      id: botId,
      socketId: null,
      name: botNames[bots.length % botNames.length],
      avatar: null,
      color: AVATAR_COLORS[(room.players.size + 2) % AVATAR_COLORS.length],
      ready: true,
      score: 0,
      isBot: true,
      connected: true,
    });
    this.broadcastRoom(room);
  }

  removeBots(room, requesterId) {
    if (room.hostId !== requesterId) return;
    for (const [id, p] of room.players.entries()) {
      if (p.isBot) room.players.delete(id);
    }
    this.broadcastRoom(room);
  }

  selectGame(room, requesterId, gameId) {
    if (room.hostId !== requesterId) return;
    const found = GAMES_CATALOG.find((g) => g.id === gameId);
    if (!found) return;
    room.selectedGameId = gameId;
    room.phase = 'setup';
    if (gameId === 'reaction-arena') room.settings.rounds = 5;
    else if (gameId === 'trivia-clash') room.settings.rounds = 6;
    else if (gameId === 'draw-guess') room.settings.rounds = Math.min(6, Math.max(2, room.players.size * 2));
    else if (gameId === 'impostor-word') room.settings.rounds = 3;
    this.broadcastRoom(room);
  }

  updateSettings(room, requesterId, partial) {
    if (room.hostId !== requesterId) return;
    if (!partial || typeof partial !== 'object' || Array.isArray(partial)) return;
    const next = { ...room.settings };
    if (Number.isInteger(partial.rounds)) next.rounds = Math.min(12, Math.max(1, partial.rounds));
    if (Number.isInteger(partial.gridSize) && [3, 4].includes(partial.gridSize)) next.gridSize = partial.gridSize;
    if (Number.isInteger(partial.drawTime)) next.drawTime = Math.min(90, Math.max(35, partial.drawTime));
    if (typeof partial.withBot === 'boolean') next.withBot = partial.withBot;
    room.settings = next;
    this.broadcastRoom(room);
  }

  toggleReady(room, userId) {
    const p = room.players.get(userId);
    if (!p) return;
    p.ready = !p.ready;
    this.broadcastRoom(room);
  }

  backToLobby(room, requesterId) {
    if (room.hostId !== requesterId) return;
    this.clearTimers(room);
    room.phase = 'lobby';
    room.gameState = null;
    room.lastResults = null;
    for (const p of room.players.values()) {
      if (!p.isBot) p.ready = false;
    }
    this.broadcastRoom(room);
  }

  sendReaction(room, userId, emoji) {
    const p = room.players.get(userId);
    if (!p) return;
    const allowed = ['🔥', '😂', '👏', '😮', '🎯', '👑', '⚡', '❤️'];
    if (!allowed.includes(emoji)) return;
    this.io.to(room.roomId).emit('room:reaction', {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId,
      name: p.name,
      emoji,
    });
  }

  handleChat(room, userId, rawText) {
    const p = room.players.get(userId);
    const text = String(rawText || '').trim().slice(0, 140);
    if (!p || !text) return;

    // Intercept guess if Draw & Guess is in drawing phase
    if (
      room.phase === 'playing' &&
      room.selectedGameId === 'draw-guess' &&
      room.gameState?.subPhase === 'drawing'
    ) {
      const gs = room.gameState;
      if (userId !== gs.artistId && !gs.guessedIds.includes(userId)) {
        const norm = normalizeGuess(text);
        const matchAr = normalizeGuess(gs.word.ar);
        const matchEn = normalizeGuess(gs.word.en);
        if (norm && (norm === matchAr || norm === matchEn)) {
          gs.guessedIds.push(userId);
          const rank = gs.guessedIds.length;
          const pts = rank === 1 ? 120 : rank === 2 ? 90 : 70;
          p.score += pts;
          gs.roundScores[userId] = (gs.roundScores[userId] || 0) + pts;
          const artist = room.players.get(gs.artistId);
          if (artist) {
            artist.score += 35;
            gs.roundScores[gs.artistId] = (gs.roundScores[gs.artistId] || 0) + 35;
          }
          this.addSystemMessage(
            room,
            `🎉 ${p.name} خمّن الكلمة بنجاح! (+${pts} نقطة)`,
            `🎉 ${p.name} guessed the word! (+${pts} pts)`,
            { correctGuess: true }
          );

          const nonArtists = this.getHumanPlayers(room).filter((x) => x.id !== gs.artistId);
          if (nonArtists.every((x) => gs.guessedIds.includes(x.id))) {
            this.finishDrawRound(room);
            return;
          }
          this.broadcastRoom(room);
          return;
        }
      }
      // Hide secret word if artist accidentally types it
      if (userId === gs.artistId) {
        const norm = normalizeGuess(text);
        if (norm === normalizeGuess(gs.word.ar) || norm === normalizeGuess(gs.word.en)) {
          return;
        }
      }
    }

    room.chat.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: userId,
      senderName: p.name,
      senderColor: p.color,
      text,
      ts: Date.now(),
    });
    if (room.chat.length > 60) room.chat = room.chat.slice(-60);
    this.broadcastRoom(room);
  }

  startGame(room, requesterId) {
    if (room.hostId !== requesterId) return { error: 'Only host can start' };
    const cat = GAMES_CATALOG.find((g) => g.id === room.selectedGameId);
    if (!cat) return { error: 'Game not found' };

    // Auto-add AI bot if 1 player starts a bot-supported 2-player game
    if (cat.supportsBot && room.players.size < cat.minPlayers) {
      this.addDemoBot(room, requesterId);
    }

    if (room.players.size < cat.minPlayers) {
      return {
        errorAr: `هذه اللعبة تحتاج ${cat.minPlayers} لاعبين على الأقل للبدء.`,
        errorEn: `This game requires at least ${cat.minPlayers} players.`,
      };
    }

    this.clearTimers(room);
    room.phase = 'playing';
    room.lastResults = null;

    switch (cat.id) {
      case 'draw-guess':
        this.initDrawGuess(room);
        break;
      case 'trivia-clash':
        this.initTriviaClash(room);
        break;
      case 'connect-four':
        this.initConnectFour(room);
        break;
      case 'impostor-word':
        this.initImpostorWord(room);
        break;
      case 'tic-tac-toe':
        this.initTicTacToe(room);
        break;
      case 'reaction-arena':
        this.initReactionArena(room);
        break;
    }
    this.broadcastRoom(room);
    return { ok: true };
  }

  // ==================== 1. DRAW & GUESS ====================
  initDrawGuess(room) {
    const humans = this.getHumanPlayers(room);
    const totalRounds = Math.min(8, Math.max(2, Number(room.settings.rounds) || humans.length));
    room.gameState = {
      type: 'draw-guess',
      round: 0,
      totalRounds,
      artistOrder: humans.map((p) => p.id),
      artistId: null,
      subPhase: 'choosing', // choosing | drawing | round_end
      wordChoices: [],
      word: null,
      strokes: [],
      guessedIds: [],
      roundScores: {},
      matchScores: {},
      endsAt: null,
    };
    this.nextDrawRound(room);
  }

  nextDrawRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'draw-guess') return;
    this.clearTimers(room);
    gs.round += 1;
    if (gs.round > gs.totalRounds) {
      this.finishGame(room, gs.matchScores);
      return;
    }
    const order = gs.artistOrder.filter((id) => room.players.has(id));
    if (order.length === 0) {
      this.backToLobby(room, room.hostId);
      return;
    }
    gs.artistId = order[(gs.round - 1) % order.length];
    gs.subPhase = 'choosing';
    gs.wordChoices = shuffle(DRAW_WORDS).slice(0, 3);
    gs.word = null;
    gs.strokes = [];
    gs.guessedIds = [];
    gs.roundScores = {};
    gs.endsAt = Date.now() + 12000;

    this.schedule(room, () => {
      if (room.gameState?.subPhase === 'choosing') {
        this.chooseDrawWord(room, gs.artistId, 0);
      }
    }, 12000);
    this.broadcastRoom(room);
  }

  chooseDrawWord(room, userId, choiceIndex) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'draw-guess' || gs.subPhase !== 'choosing' || userId !== gs.artistId) return;
    if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= gs.wordChoices.length) return;
    this.clearTimers(room);
    gs.word = gs.wordChoices[choiceIndex] || gs.wordChoices[0];
    gs.subPhase = 'drawing';
    const drawSecs = Math.min(90, Math.max(35, Number(room.settings.drawTime) || 65));
    gs.endsAt = Date.now() + drawSecs * 1000;

    this.schedule(room, () => {
      this.finishDrawRound(room);
    }, drawSecs * 1000);
    this.broadcastRoom(room);
  }

  finishDrawRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'draw-guess' || gs.subPhase === 'round_end') return;
    this.clearTimers(room);
    gs.subPhase = 'round_end';
    gs.endsAt = Date.now() + 4500;
    for (const [uid, pts] of Object.entries(gs.roundScores)) {
      gs.matchScores[uid] = (gs.matchScores[uid] || 0) + pts;
    }
    this.schedule(room, () => this.nextDrawRound(room), 4500);
    this.broadcastRoom(room);
  }

  // ==================== 2. TRIVIA CLASH ====================
  initTriviaClash(room) {
    const totalRounds = Math.min(12, Math.max(3, Number(room.settings.rounds) || 6));
    const questions = shuffle(TRIVIA_QUESTIONS).slice(0, totalRounds);
    room.gameState = {
      type: 'trivia-clash',
      round: 0,
      totalRounds: questions.length,
      questions,
      currentQuestion: null,
      subPhase: 'question', // question | reveal
      answers: {}, // userId -> { option, ms }
      streaks: {},
      matchScores: {},
      roundGains: {},
      startedAt: null,
      endsAt: null,
    };
    this.nextTriviaRound(room);
  }

  nextTriviaRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'trivia-clash') return;
    this.clearTimers(room);
    gs.round += 1;
    if (gs.round > gs.totalRounds) {
      this.finishGame(room, gs.matchScores);
      return;
    }
    gs.currentQuestion = gs.questions[gs.round - 1];
    gs.subPhase = 'question';
    gs.answers = {};
    gs.roundGains = {};
    gs.startedAt = Date.now();
    gs.endsAt = Date.now() + 15000;

    // Schedule bot answers
    for (const p of room.players.values()) {
      if (p.isBot) {
        const delay = 2200 + Math.floor(Math.random() * 4200);
        this.schedule(room, () => {
          if (room.gameState?.subPhase !== 'question') return;
          const correct = Math.random() < 0.7;
          const opt = correct
            ? gs.currentQuestion.answer
            : (gs.currentQuestion.answer + 1 + Math.floor(Math.random() * 3)) % 4;
          this.submitTriviaAnswer(room, p.id, opt);
        }, delay);
      }
    }

    this.schedule(room, () => this.revealTriviaRound(room), 15000);
    this.broadcastRoom(room);
  }

  submitTriviaAnswer(room, userId, optionIndex) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'trivia-clash' || gs.subPhase !== 'question') return;
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex > 3 || !room.players.has(userId)) return;
    if (gs.answers[userId] !== undefined) return;
    gs.answers[userId] = {
      option: Number(optionIndex),
      ms: Math.max(100, Date.now() - gs.startedAt),
    };
    const allIds = [...room.players.keys()];
    if (allIds.every((id) => gs.answers[id] !== undefined)) {
      this.revealTriviaRound(room);
    } else {
      this.broadcastRoom(room);
    }
  }

  revealTriviaRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'trivia-clash' || gs.subPhase === 'reveal') return;
    this.clearTimers(room);
    gs.subPhase = 'reveal';
    gs.endsAt = Date.now() + 4500;

    const correctIdx = gs.currentQuestion.answer;
    for (const p of room.players.values()) {
      const ans = gs.answers[p.id];
      if (ans && ans.option === correctIdx) {
        gs.streaks[p.id] = (gs.streaks[p.id] || 0) + 1;
        const speedBonus = Math.max(0, Math.round((15000 - ans.ms) / 250));
        const streakBonus = Math.min(60, (gs.streaks[p.id] - 1) * 20);
        const pts = 100 + speedBonus + streakBonus;
        p.score += pts;
        gs.matchScores[p.id] = (gs.matchScores[p.id] || 0) + pts;
        gs.roundGains[p.id] = pts;
      } else {
        gs.streaks[p.id] = 0;
        gs.roundGains[p.id] = 0;
      }
    }

    this.schedule(room, () => this.nextTriviaRound(room), 4500);
    this.broadcastRoom(room);
  }

  // ==================== 3. CONNECT FOUR ====================
  initConnectFour(room) {
    const players = this.getActivePlayers(room);
    const seats = [players[0].id, players[1].id];
    room.gameState = {
      type: 'connect-four',
      rows: 6,
      cols: 7,
      board: Array.from({ length: 6 }, () => Array(7).fill(null)),
      seats, // [p0, p1]
      turn: 0,
      winner: null, // null | 0 | 1 | 'draw'
      winningCells: [],
      lastMove: null,
      matchScores: { [seats[0]]: 0, [seats[1]]: 0 },
    };
    this.maybeTriggerConnectFourBot(room);
  }

  checkConnectFourWin(board, rows, cols) {
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = board[r][c];
        if (cell === null) continue;
        for (const [dr, dc] of dirs) {
          const cells = [[r, c]];
          for (let k = 1; k < 4; k++) {
            const nr = r + dr * k;
            const nc = c + dc * k;
            if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && board[nr][nc] === cell) {
              cells.push([nr, nc]);
            } else break;
          }
          if (cells.length === 4) return { winner: cell, cells };
        }
      }
    }
    if (board[0].every((x) => x !== null)) return { winner: 'draw', cells: [] };
    return null;
  }

  dropConnectFourDisc(room, userId, col) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'connect-four' || gs.winner !== null) return;
    if (gs.seats[gs.turn] !== userId) return;
    if (!Number.isInteger(col) || col < 0 || col >= gs.cols) return;

    let targetRow = -1;
    for (let r = gs.rows - 1; r >= 0; r--) {
      if (gs.board[r][col] === null) {
        targetRow = r;
        break;
      }
    }
    if (targetRow === -1) return;

    gs.board[targetRow][col] = gs.turn;
    gs.lastMove = [targetRow, col];

    const res = this.checkConnectFourWin(gs.board, gs.rows, gs.cols);
    if (res) {
      gs.winner = res.winner;
      gs.winningCells = res.cells;
      if (res.winner === 0 || res.winner === 1) {
        const winId = gs.seats[res.winner];
        const wp = room.players.get(winId);
        if (wp) wp.score += 150;
        gs.matchScores[winId] = (gs.matchScores[winId] || 0) + 150;
      }
    } else {
      gs.turn = gs.turn === 0 ? 1 : 0;
      this.maybeTriggerConnectFourBot(room);
    }
    this.broadcastRoom(room);
  }

  maybeTriggerConnectFourBot(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'connect-four' || gs.winner !== null) return;
    const currentId = gs.seats[gs.turn];
    const p = room.players.get(currentId);
    if (!p?.isBot) return;

    this.schedule(room, () => {
      const validCols = [];
      for (let c = 0; c < gs.cols; c++) {
        if (gs.board[0][c] === null) validCols.push(c);
      }
      if (validCols.length === 0) return;

      const tryMove = (col, who) => {
        const copy = gs.board.map((row) => [...row]);
        for (let r = gs.rows - 1; r >= 0; r--) {
          if (copy[r][col] === null) {
            copy[r][col] = who;
            return this.checkConnectFourWin(copy, gs.rows, gs.cols)?.winner === who;
          }
        }
        return false;
      };

      let chosen = validCols.find((c) => tryMove(c, gs.turn));
      if (chosen === undefined) chosen = validCols.find((c) => tryMove(c, 1 - gs.turn));
      if (chosen === undefined) {
        const centerPref = [3, 2, 4, 1, 5, 0, 6];
        chosen = centerPref.find((c) => validCols.includes(c));
      }
      this.dropConnectFourDisc(room, currentId, chosen);
    }, 650);
  }

  rematchBoardGame(room, requesterId, swap = false) {
    if (room.hostId !== requesterId) return;
    const gs = room.gameState;
    if (!gs) return;
    if (gs.type === 'connect-four') {
      const seats = swap ? [gs.seats[1], gs.seats[0]] : gs.seats;
      const prevScores = gs.matchScores || {};
      room.gameState = {
        ...gs,
        board: Array.from({ length: 6 }, () => Array(7).fill(null)),
        seats,
        turn: 0,
        winner: null,
        winningCells: [],
        lastMove: null,
        matchScores: prevScores,
      };
      this.maybeTriggerConnectFourBot(room);
      this.broadcastRoom(room);
    } else if (gs.type === 'tic-tac-toe') {
      const seats = swap ? [gs.seats[1], gs.seats[0]] : gs.seats;
      const size = gs.size;
      room.gameState = {
        ...gs,
        board: Array(size * size).fill(null),
        seats,
        turn: 0,
        winner: null,
        winningLine: [],
      };
      this.maybeTriggerTicTacToeBot(room);
      this.broadcastRoom(room);
    }
  }

  // ==================== 4. IMPOSTOR WORD (مين الجاسوس؟) ====================
  initImpostorWord(room) {
    const totalRounds = Math.min(6, Math.max(1, Number(room.settings.rounds) || 3));
    room.gameState = {
      type: 'impostor-word',
      round: 0,
      totalRounds,
      subPhase: 'clues', // clues | voting | impostor_guess | round_end
      wordObj: null,
      impostorId: null,
      clues: {}, // userId -> string
      votes: {}, // voterId -> targetId
      accusedId: null,
      impostorGuess: null,
      roundOutcome: null,
      matchScores: {},
      endsAt: null,
    };
    this.nextImpostorRound(room);
  }

  nextImpostorRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'impostor-word') return;
    this.clearTimers(room);
    gs.round += 1;
    if (gs.round > gs.totalRounds) {
      this.finishGame(room, gs.matchScores);
      return;
    }
    const players = this.getActivePlayers(room);
    gs.wordObj = shuffle(IMPOSTOR_WORDS)[0];
    gs.impostorId = players[Math.floor(Math.random() * players.length)].id;
    gs.subPhase = 'clues';
    gs.clues = {};
    gs.votes = {};
    gs.accusedId = null;
    gs.impostorGuess = null;
    gs.roundOutcome = null;
    gs.endsAt = Date.now() + 90000;

    // Bots submit simple clues automatically
    for (const p of players) {
      if (p.isBot) {
        this.schedule(room, () => {
          if (room.gameState?.subPhase !== 'clues') return;
          gs.clues[p.id] = p.id === gs.impostorId
            ? 'شيء معروف ويحبه الكثير!'
            : 'تلميح ذكي مرتبط بالتصنيف!';
          this.checkImpostorCluesDone(room);
        }, 1800 + Math.random() * 2000);
      }
    }

    this.schedule(room, () => this.startImpostorVoting(room), 90000);
    this.broadcastRoom(room);
  }

  submitImpostorClue(room, userId, clueText) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'impostor-word' || gs.subPhase !== 'clues') return;
    if (!room.players.has(userId)) return;
    const text = typeof clueText === 'string' ? clueText.trim().slice(0, 80) : '';
    if (!text) return;
    gs.clues[userId] = text;
    this.checkImpostorCluesDone(room);
  }

  checkImpostorCluesDone(room) {
    const gs = room.gameState;
    const allIds = [...room.players.keys()];
    if (allIds.every((id) => Boolean(gs.clues[id]))) {
      this.startImpostorVoting(room);
    } else {
      this.broadcastRoom(room);
    }
  }

  startImpostorVoting(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'impostor-word' || gs.subPhase !== 'clues') return;
    this.clearTimers(room);
    gs.subPhase = 'voting';
    gs.votes = {};
    gs.endsAt = Date.now() + 35000;

    const players = this.getActivePlayers(room);
    for (const p of players) {
      if (p.isBot) {
        this.schedule(room, () => {
          if (room.gameState?.subPhase !== 'voting') return;
          const others = players.filter((x) => x.id !== p.id);
          const pick = others[Math.floor(Math.random() * others.length)];
          if (pick) this.submitImpostorVote(room, p.id, pick.id);
        }, 1500 + Math.random() * 2500);
      }
    }

    this.schedule(room, () => this.resolveImpostorVotes(room), 35000);
    this.broadcastRoom(room);
  }

  submitImpostorVote(room, voterId, targetId) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'impostor-word' || gs.subPhase !== 'voting') return;
    if (typeof targetId !== 'string' || voterId === targetId || !room.players.has(voterId) || !room.players.has(targetId)) return;
    gs.votes[voterId] = targetId;

    const allIds = [...room.players.keys()];
    if (allIds.every((id) => Boolean(gs.votes[id]))) {
      this.resolveImpostorVotes(room);
    } else {
      this.broadcastRoom(room);
    }
  }

  resolveImpostorVotes(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'impostor-word' || gs.subPhase !== 'voting') return;
    this.clearTimers(room);

    const tally = {};
    for (const targetId of Object.values(gs.votes)) {
      tally[targetId] = (tally[targetId] || 0) + 1;
    }
    const sorted = Object.entries(tally).sort((a, b) => b[1] - a[1]);
    const top = sorted[0];
    const isTie = sorted.length > 1 && sorted[1][1] === top[1];
    gs.accusedId = !top || isTie ? null : top[0];

    if (gs.accusedId === gs.impostorId) {
      // Impostor caught! Give impostor one chance to guess the word
      gs.subPhase = 'impostor_guess';
      gs.endsAt = Date.now() + 18000;
      const imp = room.players.get(gs.impostorId);
      if (imp?.isBot) {
        this.schedule(room, () => this.submitImpostorFinalGuess(room, gs.impostorId, 'تخمين'), 2000);
      } else {
        this.schedule(room, () => this.finishImpostorRound(room, 'citizens'), 18000);
      }
      this.broadcastRoom(room);
    } else {
      this.finishImpostorRound(room, 'impostor_escaped');
    }
  }

  submitImpostorFinalGuess(room, userId, guessText) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'impostor-word' || gs.subPhase !== 'impostor_guess') return;
    if (userId !== gs.impostorId) return;
    if (typeof guessText !== 'string') return;
    gs.impostorGuess = guessText.trim().slice(0, 60);
    const norm = normalizeGuess(gs.impostorGuess);
    const right = norm && (norm === normalizeGuess(gs.wordObj.wordAr) || norm === normalizeGuess(gs.wordObj.wordEn));
    this.finishImpostorRound(room, right ? 'impostor_guessed' : 'citizens');
  }

  finishImpostorRound(room, outcome) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'impostor-word' || gs.subPhase === 'round_end') return;
    this.clearTimers(room);
    gs.subPhase = 'round_end';
    gs.roundOutcome = outcome;
    gs.endsAt = Date.now() + 5500;

    if (outcome === 'citizens') {
      for (const p of room.players.values()) {
        if (p.id !== gs.impostorId) {
          p.score += 100;
          gs.matchScores[p.id] = (gs.matchScores[p.id] || 0) + 100;
        }
      }
    } else {
      const imp = room.players.get(gs.impostorId);
      if (imp) {
        imp.score += 180;
        gs.matchScores[imp.id] = (gs.matchScores[imp.id] || 0) + 180;
      }
    }

    this.schedule(room, () => this.nextImpostorRound(room), 5500);
    this.broadcastRoom(room);
  }

  // ==================== 5. TIC-TAC-TOE PRO ====================
  initTicTacToe(room) {
    const players = this.getActivePlayers(room);
    const size = Number(room.settings.gridSize) === 4 ? 4 : 3;
    const seats = [players[0].id, players[1].id];
    room.gameState = {
      type: 'tic-tac-toe',
      size,
      board: Array(size * size).fill(null),
      seats,
      turn: 0,
      winner: null, // null | 0 | 1 | 'draw'
      winningLine: [],
      matchScores: { [seats[0]]: 0, [seats[1]]: 0 },
    };
    this.maybeTriggerTicTacToeBot(room);
  }

  getTicTacToeLines(size) {
    const lines = [];
    for (let r = 0; r < size; r++) {
      lines.push(Array.from({ length: size }, (_, c) => r * size + c));
    }
    for (let c = 0; c < size; c++) {
      lines.push(Array.from({ length: size }, (_, r) => r * size + c));
    }
    lines.push(Array.from({ length: size }, (_, i) => i * size + i));
    lines.push(Array.from({ length: size }, (_, i) => i * size + (size - 1 - i)));
    return lines;
  }

  checkTicTacToeWin(board, size) {
    for (const line of this.getTicTacToeLines(size)) {
      const first = board[line[0]];
      if (first !== null && line.every((idx) => board[idx] === first)) {
        return { winner: first, line };
      }
    }
    if (board.every((x) => x !== null)) return { winner: 'draw', line: [] };
    return null;
  }

  playTicTacToeCell(room, userId, idx) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'tic-tac-toe' || gs.winner !== null) return;
    if (gs.seats[gs.turn] !== userId) return;
    if (!Number.isInteger(idx) || idx < 0 || idx >= gs.board.length || gs.board[idx] !== null) return;

    gs.board[idx] = gs.turn;
    const res = this.checkTicTacToeWin(gs.board, gs.size);
    if (res) {
      gs.winner = res.winner;
      gs.winningLine = res.line;
      if (res.winner === 0 || res.winner === 1) {
        const winId = gs.seats[res.winner];
        const wp = room.players.get(winId);
        if (wp) wp.score += 100;
        gs.matchScores[winId] = (gs.matchScores[winId] || 0) + 100;
      }
    } else {
      gs.turn = gs.turn === 0 ? 1 : 0;
      this.maybeTriggerTicTacToeBot(room);
    }
    this.broadcastRoom(room);
  }

  maybeTriggerTicTacToeBot(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'tic-tac-toe' || gs.winner !== null) return;
    const botId = gs.seats[gs.turn];
    const p = room.players.get(botId);
    if (!p?.isBot) return;

    this.schedule(room, () => {
      const empty = gs.board.map((v, i) => (v === null ? i : -1)).filter((i) => i !== -1);
      if (empty.length === 0) return;
      const tryCell = (i, who) => {
        const copy = [...gs.board];
        copy[i] = who;
        return this.checkTicTacToeWin(copy, gs.size)?.winner === who;
      };
      let move = empty.find((i) => tryCell(i, gs.turn));
      if (move === undefined) move = empty.find((i) => tryCell(i, 1 - gs.turn));
      if (move === undefined && gs.size === 3 && gs.board[4] === null) move = 4;
      if (move === undefined) move = empty[Math.floor(Math.random() * empty.length)];
      this.playTicTacToeCell(room, botId, move);
    }, 550);
  }

  // ==================== 6. REACTION ARENA ====================
  initReactionArena(room) {
    const totalRounds = Math.min(8, Math.max(3, Number(room.settings.rounds) || 5));
    room.gameState = {
      type: 'reaction-arena',
      round: 0,
      totalRounds,
      subPhase: 'waiting', // waiting | go | round_end
      goAt: null,
      times: {}, // userId -> number (ms) | 'false_start'
      roundWinnerId: null,
      matchScores: {},
      endsAt: null,
    };
    this.nextReactionRound(room);
  }

  nextReactionRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'reaction-arena') return;
    this.clearTimers(room);
    gs.round += 1;
    if (gs.round > gs.totalRounds) {
      this.finishGame(room, gs.matchScores);
      return;
    }
    gs.subPhase = 'waiting';
    gs.goAt = null;
    gs.times = {};
    gs.roundWinnerId = null;
    gs.endsAt = null;

    const delay = 1800 + Math.floor(Math.random() * 2800);
    this.schedule(room, () => {
      if (room.gameState?.type !== 'reaction-arena' || room.gameState?.subPhase !== 'waiting') return;
      gs.subPhase = 'go';
      gs.goAt = Date.now();
      gs.endsAt = Date.now() + 4000;

      // Bots react between 220ms and 390ms
      for (const p of room.players.values()) {
        if (p.isBot) {
          const botMs = 220 + Math.floor(Math.random() * 170);
          this.schedule(room, () => this.tapReaction(room, p.id), botMs);
        }
      }

      this.schedule(room, () => this.finishReactionRound(room), 4000);
      this.broadcastRoom(room);
    }, delay);

    this.broadcastRoom(room);
  }

  tapReaction(room, userId) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'reaction-arena') return;
    if (gs.times[userId] !== undefined) return;

    if (gs.subPhase === 'waiting') {
      gs.times[userId] = 'false_start';
      this.broadcastRoom(room);
      return;
    }

    if (gs.subPhase === 'go') {
      gs.times[userId] = Math.max(40, Date.now() - gs.goAt);
      const allIds = [...room.players.keys()];
      if (allIds.every((id) => gs.times[id] !== undefined)) {
        this.finishReactionRound(room);
      } else {
        this.broadcastRoom(room);
      }
    }
  }

  finishReactionRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'reaction-arena' || gs.subPhase === 'round_end') return;
    this.clearTimers(room);
    gs.subPhase = 'round_end';
    gs.endsAt = Date.now() + 3500;

    const valid = Object.entries(gs.times)
      .filter(([, v]) => typeof v === 'number')
      .sort((a, b) => a[1] - b[1]);

    const rewards = [100, 65, 40, 20];
    valid.forEach(([uid], idx) => {
      const pts = rewards[idx] || 15;
      const p = room.players.get(uid);
      if (p) p.score += pts;
      gs.matchScores[uid] = (gs.matchScores[uid] || 0) + pts;
    });
    gs.roundWinnerId = valid[0]?.[0] || null;

    this.schedule(room, () => this.nextReactionRound(room), 3500);
    this.broadcastRoom(room);
  }

  // ==================== FINISH & SANITIZED BROADCAST ====================
  finishGame(room, matchScores = {}) {
    this.clearTimers(room);
    room.phase = 'results';
    const ranking = [...room.players.values()]
      .map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        isBot: p.isBot,
        matchScore: matchScores[p.id] || 0,
        totalScore: p.score,
      }))
      .sort((a, b) => b.matchScore - a.matchScore || b.totalScore - a.totalScore);

    room.lastResults = {
      gameId: room.selectedGameId,
      ranking,
    };
    room.gameState = null;
    this.broadcastRoom(room);
  }

  sanitizeGameStateForUser(room, userId) {
    const gs = room.gameState;
    if (!gs) return null;

    if (gs.type === 'draw-guess') {
      const isArtist = userId === gs.artistId;
      const reveal = gs.subPhase === 'round_end' || isArtist || gs.guessedIds.includes(userId);
      return {
        type: gs.type,
        round: gs.round,
        totalRounds: gs.totalRounds,
        artistId: gs.artistId,
        subPhase: gs.subPhase,
        wordChoices: isArtist && gs.subPhase === 'choosing' ? gs.wordChoices : [],
        word: reveal ? gs.word : null,
        wordMeta: gs.word
          ? {
              catAr: gs.word.catAr,
              catEn: gs.word.catEn,
              lengthAr: gs.word.ar.length,
              lengthEn: gs.word.en.length,
            }
          : null,
        strokes: gs.strokes,
        guessedIds: gs.guessedIds,
        roundScores: gs.roundScores,
        matchScores: gs.matchScores,
        endsAt: gs.endsAt,
      };
    }

    if (gs.type === 'trivia-clash') {
      const q = gs.currentQuestion;
      return {
        type: gs.type,
        round: gs.round,
        totalRounds: gs.totalRounds,
        subPhase: gs.subPhase,
        question: q
          ? {
              catAr: q.catAr,
              catEn: q.catEn,
              qAr: q.qAr,
              qEn: q.qEn,
              optionsAr: q.optionsAr,
              optionsEn: q.optionsEn,
              answer: gs.subPhase === 'reveal' ? q.answer : null,
            }
          : null,
        answeredIds: Object.keys(gs.answers),
        myAnswer: gs.answers[userId]?.option ?? null,
        roundGains: gs.subPhase === 'reveal' ? gs.roundGains : {},
        streaks: gs.streaks,
        matchScores: gs.matchScores,
        endsAt: gs.endsAt,
      };
    }

    if (gs.type === 'impostor-word') {
      const isImpostor = userId === gs.impostorId;
      const revealAll = gs.subPhase === 'round_end';
      return {
        type: gs.type,
        round: gs.round,
        totalRounds: gs.totalRounds,
        subPhase: gs.subPhase,
        isImpostor,
        category: gs.wordObj ? { ar: gs.wordObj.catAr, en: gs.wordObj.catEn } : null,
        secretWord: !isImpostor || revealAll
          ? { ar: gs.wordObj?.wordAr, en: gs.wordObj?.wordEn }
          : null,
        impostorId: revealAll || gs.subPhase === 'impostor_guess' ? gs.impostorId : null,
        clues: gs.clues,
        votedIds: Object.keys(gs.votes),
        votes: revealAll ? gs.votes : {},
        myVote: gs.votes[userId] || null,
        accusedId: gs.accusedId,
        impostorGuess: gs.impostorGuess,
        roundOutcome: gs.roundOutcome,
        matchScores: gs.matchScores,
        endsAt: gs.endsAt,
      };
    }

    return gs;
  }

  broadcastRoom(room) {
    const playersList = [...room.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      color: p.color,
      ready: p.ready,
      score: p.score,
      isBot: p.isBot,
    }));

    for (const p of room.players.values()) {
      if (!p.socketId) continue;
      this.io.to(p.socketId).emit('room:state', {
        roomId: room.roomId,
        hostId: room.hostId,
        phase: room.phase,
        selectedGameId: room.selectedGameId,
        settings: room.settings,
        players: playersList,
        chat: room.chat,
        catalog: GAMES_CATALOG,
        gameState: this.sanitizeGameStateForUser(room, p.id),
        lastResults: room.lastResults,
        serverTime: Date.now(),
      });
    }
  }
}
