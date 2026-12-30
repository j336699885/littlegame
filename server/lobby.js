'use strict';

const fs = require('fs');
const path = require('path');
const {
  GAME_CATALOG,
  AVATARS,
  BOT_PROFILES,
  REACTION_EMOJIS,
  randInt,
} = require('./games/common');
const { GAME_ENGINES } = require('./games');
const { checkContent, sanitizeNickname } = require('./moderation');

const DATA_DIR = path.join(__dirname, '..', 'data');
const PROFILES_FILE = path.join(DATA_DIR, 'players.json');

class LobbyManager {
  constructor() {
    this.profiles = new Map(); // clientId -> { clientId, name, avatar, coins, wins, gamesPlayed, bailouts }
    this.connections = new Map(); // ws -> { ws, clientId, roomCode }
    this.rooms = new Map(); // code -> Room
    this.loadProfiles();
  }

  loadProfiles() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (fs.existsSync(PROFILES_FILE)) {
        const raw = JSON.parse(fs.readFileSync(PROFILES_FILE, 'utf8'));
        if (Array.isArray(raw)) {
          for (const p of raw) {
            if (p && p.clientId) this.profiles.set(p.clientId, p);
          }
        }
      }
    } catch (err) {
      console.error('Failed to load profiles:', err.message);
    }
  }

  saveProfiles() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const list = Array.from(this.profiles.values()).slice(0, 200);
      fs.writeFileSync(PROFILES_FILE, JSON.stringify(list, null, 2), 'utf8');
    } catch (err) {
      console.error('Failed to save profiles:', err.message);
    }
  }

  onConnect(ws) {
    this.connections.set(ws, { ws, clientId: null, roomCode: null, chatTimestamps: [] });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch (_) {
        return;
      }
      this.handleMessage(ws, msg);
    });

    ws.on('close', () => {
      this.handleDisconnect(ws);
    });
  }

  handleDisconnect(ws) {
    const conn = this.connections.get(ws);
    if (!conn) return;
    const clientId = conn.clientId;
    const roomCode = conn.roomCode;
    this.connections.delete(ws);

    if (roomCode && clientId) {
      const room = this.rooms.get(roomCode);
      // Only start grace timer if this client doesn't have another active connection in the same room
      const hasOtherConn = Array.from(this.connections.values()).some(
        (c) => c.clientId === clientId && c.roomCode === roomCode && !c.ws.closed
      );
      if (room && !hasOtherConn) {
        room.scheduleDisconnect(clientId, () => {
          room.removeHuman(clientId);
          if (room.humanCount() === 0) {
            room.destroy();
            this.rooms.delete(room.code);
          } else {
            room.broadcastState();
          }
          this.broadcastLobby();
        });
      }
    }
    this.broadcastLobby();
  }

  getSocketForClient(clientId) {
    for (const [ws, info] of this.connections.entries()) {
      if (info.clientId === clientId && !ws.closed) return ws;
    }
    return null;
  }

  sendToClient(clientId, obj) {
    const ws = this.getSocketForClient(clientId);
    if (ws) ws.sendJSON(obj);
  }

  handleMessage(ws, msg) {
    const conn = this.connections.get(ws);
    if (!conn || !msg || typeof msg.type !== 'string') return;
    if (msg.type === 'ping') {
      ws.sendJSON({ type: 'pong' });
      return;
    }

    try {
      this._dispatchMessage(ws, conn, msg);
    } catch (err) {
      console.error('handleMessage error:', err);
      ws.sendJSON({ type: 'toast', text: '⚠️ 伺服器處理操作時發生異常，請重試一次！' });
    }
  }

  _dispatchMessage(ws, conn, msg) {

    if (msg.type === 'auth') {
      const clientId = String(msg.clientId || '').slice(0, 48) || `p_${Date.now()}_${randInt(100, 999)}`;
      const cleanName = sanitizeNickname(msg.name);
      const avatar = AVATARS.includes(msg.avatar) ? msg.avatar : AVATARS[0];

      let profile = this.profiles.get(clientId);
      if (!profile) {
        profile = {
          clientId,
          name: cleanName,
          avatar,
          coins: 1000,
          wins: 0,
          gamesPlayed: 0,
          bailouts: 0,
        };
        this.profiles.set(clientId, profile);
      } else {
        profile.name = cleanName;
        profile.avatar = avatar;
      }
      conn.clientId = clientId;
      this.saveProfiles();

      ws.sendJSON({
        type: 'welcome',
        profile,
        catalog: GAME_CATALOG,
        avatars: AVATARS,
        reactions: REACTION_EMOJIS,
      });

      // Re-attach if client was disconnected briefly from a room
      const wantedCode = String(msg.reconnectRoomCode || '').trim().toUpperCase();
      let resumedRoom = wantedCode ? this.rooms.get(wantedCode) : null;
      if (!resumedRoom || !resumedRoom.hasHuman(clientId)) {
        resumedRoom = null;
        for (const r of this.rooms.values()) {
          if (r.hasHuman(clientId)) {
            resumedRoom = r;
            break;
          }
        }
      }
      if (resumedRoom) {
        resumedRoom.cancelDisconnect(clientId);
        conn.roomCode = resumedRoom.code;
        ws.sendJSON(resumedRoom.getFullState());
      } else {
        this.sendLobbyState(ws);
      }
      this.broadcastLobby();
      return;
    }

    if (!conn.clientId) return;
    const profile = this.profiles.get(conn.clientId);
    if (!profile) return;

    switch (msg.type) {
      case 'get_lobby': {
        this.sendLobbyState(ws);
        break;
      }

      case 'get_room': {
        if (conn.roomCode) {
          const room = this.rooms.get(conn.roomCode);
          if (room) ws.sendJSON(room.getFullState());
          else {
            conn.roomCode = null;
            ws.sendJSON({ type: 'left_room' });
            this.sendLobbyState(ws);
          }
        } else {
          this.sendLobbyState(ws);
        }
        break;
      }
      case 'update_profile': {
        const rawName = String(msg.name || '').trim().slice(0, 14);
        if (rawName) {
          const check = checkContent(rawName);
          if (!check.ok) {
            ws.sendJSON({ type: 'toast', text: '⚠️ 暱稱包含不當詞彙或連結，已保留原設定！' });
            return;
          }
          profile.name = check.cleanText;
        }
        if (AVATARS.includes(msg.avatar)) profile.avatar = msg.avatar;
        this.saveProfiles();
        // Update in-room representation if seated
        if (conn.roomCode) {
          const room = this.rooms.get(conn.roomCode);
          if (room) {
            const seat = room.players.find((p) => p.id === profile.clientId);
            if (seat) {
              seat.name = profile.name;
              seat.avatar = profile.avatar;
            }
            const spec = room.spectators.find((s) => s.id === profile.clientId);
            if (spec) {
              spec.name = profile.name;
              spec.avatar = profile.avatar;
            }
            room.broadcastState();
          }
        }
        ws.sendJSON({ type: 'profile_updated', profile });
        this.broadcastLobby();
        break;
      }

      case 'claim_bailout': {
        if (profile.coins >= 100) {
          ws.sendJSON({ type: 'toast', text: '金幣還很充足（100 以上無法領取救濟金）喔！' });
          return;
        }
        profile.coins += 500;
        profile.bailouts = (profile.bailouts || 0) + 1;
        this.saveProfiles();
        ws.sendJSON({ type: 'profile_updated', profile });
        ws.sendJSON({ type: 'toast', text: '💖 已領取愛心救濟金 +500 金幣！祝你玩得開心！' });
        this.broadcastLobby();
        break;
      }

      case 'create_room': {
        if (conn.roomCode) this.leaveRoom(ws, false);
        const gameId = GAME_ENGINES[msg.gameId] ? msg.gameId : 'crash';
        const totalRounds = [3, 5, 7, 10].includes(Number(msg.totalRounds)) ? Number(msg.totalRounds) : 5;
        const botCount = Math.max(0, Math.min(4, Number(msg.botCount ?? 2)));
        const isPublic = msg.isPublic !== false;
        const room = this.createRoom(profile, { gameId, totalRounds, botCount, isPublic });
        conn.roomCode = room.code;
        room.broadcastState();
        this.broadcastLobby();
        break;
      }

      case 'join_room': {
        const code = String(msg.code || '').trim().toUpperCase();
        const room = this.rooms.get(code);
        if (!room) {
          ws.sendJSON({ type: 'toast', text: `找不到房號「${code}」的牌桌喔！` });
          return;
        }
        if (conn.roomCode && conn.roomCode !== code) {
          this.leaveRoom(ws, false);
        }
        const joined = room.addHuman(profile, Boolean(msg.asSpectator));
        if (!joined.ok) {
          ws.sendJSON({ type: 'toast', text: joined.reason });
          return;
        }
        conn.roomCode = room.code;
        room.broadcastState();
        this.broadcastLobby();
        break;
      }

      case 'leave_room': {
        this.leaveRoom(ws, false);
        this.sendLobbyState(ws);
        this.broadcastLobby();
        break;
      }

      case 'update_room': {
        const room = this.rooms.get(conn.roomCode);
        if (!room || room.hostId !== profile.clientId || room.status === 'playing') return;
        if (msg.gameId && GAME_ENGINES[msg.gameId]) room.gameId = msg.gameId;
        if ([3, 5, 7, 10].includes(Number(msg.totalRounds))) room.totalRounds = Number(msg.totalRounds);
        if (typeof msg.isPublic === 'boolean') room.isPublic = msg.isPublic;
        room.broadcastToast(`🎲 房主更新設定：${room.getGameMeta().name}（${room.totalRounds} 輪）`);
        room.broadcastState();
        this.broadcastLobby();
        break;
      }

      case 'add_bot': {
        const room = this.rooms.get(conn.roomCode);
        if (!room || room.hostId !== profile.clientId || room.status === 'playing') return;
        room.addBot();
        room.broadcastState();
        this.broadcastLobby();
        break;
      }

      case 'remove_bot': {
        const room = this.rooms.get(conn.roomCode);
        if (!room || room.hostId !== profile.clientId || room.status === 'playing') return;
        room.removeBot(msg.botId);
        room.broadcastState();
        this.broadcastLobby();
        break;
      }

      case 'start_game': {
        const room = this.rooms.get(conn.roomCode);
        if (!room || room.hostId !== profile.clientId) return;
        if (room.status === 'playing') return;
        if (room.players.length < 1) return;
        room.startMatch();
        this.broadcastLobby();
        break;
      }

      case 'back_to_waiting': {
        const room = this.rooms.get(conn.roomCode);
        if (!room || room.hostId !== profile.clientId || room.status === 'playing') return;
        room.resetToWaiting();
        room.broadcastState();
        this.broadcastLobby();
        break;
      }

      case 'take_seat': {
        const room = this.rooms.get(conn.roomCode);
        if (!room || room.status === 'playing') return;
        room.promoteSpectator(profile.clientId);
        room.broadcastState();
        this.broadcastLobby();
        break;
      }

      case 'game_action': {
        const room = this.rooms.get(conn.roomCode);
        if (!room || room.status !== 'playing' || !room.engine) return;
        const player = room.players.find((p) => p.id === profile.clientId);
        if (!player) return;
        room.engine.handleAction(player, msg.action || {});
        break;
      }

      case 'reaction': {
        const room = this.rooms.get(conn.roomCode);
        if (!room) return;
        const emoji = REACTION_EMOJIS.includes(msg.emoji) ? msg.emoji : '🎉';
        room.broadcast({
          type: 'reaction',
          fromId: profile.clientId,
          fromName: profile.name,
          emoji,
        });
        break;
      }

      case 'chat': {
        const room = this.rooms.get(conn.roomCode);
        if (!room) return;
        const now = Date.now();
        conn.chatTimestamps = (conn.chatTimestamps || []).filter((t) => now - t < 10000);
        if (conn.chatTimestamps.length > 0 && now - conn.chatTimestamps[conn.chatTimestamps.length - 1] < 600) {
          ws.sendJSON({ type: 'chat_blocked', reason: '打字太快囉，請稍等一下再送出～' });
          return;
        }
        if (conn.chatTimestamps.length >= 6) {
          ws.sendJSON({ type: 'chat_blocked', reason: '發言太頻繁囉，請休息幾秒再聊天！' });
          return;
        }

        const rawText = String(msg.text || '').trim().slice(0, 80);
        const mod = checkContent(rawText);
        if (!mod.ok) {
          ws.sendJSON({ type: 'chat_blocked', reason: mod.reason, category: mod.category });
          return;
        }

        conn.chatTimestamps.push(now);
        const entry = {
          id: `c_${now}_${randInt(100, 999)}`,
          kind: 'user',
          fromId: profile.clientId,
          fromName: profile.name,
          avatar: profile.avatar,
          isHost: room.hostId === profile.clientId,
          text: mod.cleanText,
          ts: now,
        };
        room.pushChat(entry);
        room.broadcast({ type: 'chat', ...entry });
        break;
      }

      case 'voice_join': {
        const room = this.rooms.get(conn.roomCode);
        if (!room || !room.hasHuman(profile.clientId)) return;
        room.voiceMembers.set(profile.clientId, {
          clientId: profile.clientId,
          muted: Boolean(msg.muted),
          speaking: false,
        });
        room.broadcast({ type: 'voice_peer_joined', clientId: profile.clientId, name: profile.name });
        room.broadcastState();
        break;
      }

      case 'voice_leave': {
        const room = this.rooms.get(conn.roomCode);
        if (!room) return;
        if (room.voiceMembers.delete(profile.clientId)) {
          room.broadcast({ type: 'voice_peer_left', clientId: profile.clientId });
          room.broadcastState();
        }
        break;
      }

      case 'voice_mute': {
        const room = this.rooms.get(conn.roomCode);
        if (!room) return;
        const vm = room.voiceMembers.get(profile.clientId);
        if (vm) {
          vm.muted = Boolean(msg.muted);
          if (vm.muted) vm.speaking = false;
          room.broadcastState();
        }
        break;
      }

      case 'voice_speaking': {
        const room = this.rooms.get(conn.roomCode);
        if (!room) return;
        const vm = room.voiceMembers.get(profile.clientId);
        if (vm) {
          vm.speaking = Boolean(msg.speaking) && !vm.muted;
          room.broadcast({
            type: 'voice_speaking',
            clientId: profile.clientId,
            speaking: vm.speaking,
          });
        }
        break;
      }

      case 'voice_signal': {
        const room = this.rooms.get(conn.roomCode);
        if (!room) return;
        const targetId = String(msg.targetId || '');
        if (!targetId || !room.voiceMembers.has(profile.clientId) || !room.voiceMembers.has(targetId)) {
          return;
        }
        this.sendToClient(targetId, {
          type: 'voice_signal',
          fromId: profile.clientId,
          signal: msg.signal,
        });
        break;
      }
    }
  }

  generateRoomCode() {
    let code;
    do {
      code = String(randInt(1000, 9999));
    } while (this.rooms.has(code));
    return code;
  }

  createRoom(hostProfile, opts) {
    const code = this.generateRoomCode();
    const room = new Room(this, code, hostProfile, opts);
    this.rooms.set(code, room);
    return room;
  }

  leaveRoom(ws, silent) {
    const conn = this.connections.get(ws);
    if (!conn || !conn.roomCode) return;
    const room = this.rooms.get(conn.roomCode);
    conn.roomCode = null;
    if (!room) return;

    room.removeHuman(conn.clientId);
    if (room.humanCount() === 0) {
      room.destroy();
      this.rooms.delete(room.code);
    } else {
      room.broadcastState();
    }
    if (!silent) {
      ws.sendJSON({ type: 'left_room' });
    }
  }

  getLeaderboard() {
    return Array.from(this.profiles.values())
      .sort((a, b) => b.coins - a.coins)
      .slice(0, 12)
      .map((p, idx) => ({
        rank: idx + 1,
        clientId: p.clientId,
        name: p.name,
        avatar: p.avatar,
        coins: p.coins,
        wins: p.wins || 0,
      }));
  }

  getLobbyPayload() {
    const rooms = [];
    for (const room of this.rooms.values()) {
      if (!room.isPublic) continue;
      rooms.push(room.getSummary());
    }
    return {
      type: 'lobby_state',
      rooms,
      leaderboard: this.getLeaderboard(),
      onlineCount: this.connections.size,
    };
  }

  sendLobbyState(ws) {
    ws.sendJSON(this.getLobbyPayload());
  }

  broadcastLobby() {
    const payload = this.getLobbyPayload();
    for (const [ws, conn] of this.connections.entries()) {
      if (conn.clientId && !conn.roomCode && !ws.closed) {
        ws.sendJSON(payload);
      }
    }
  }
}

class Room {
  constructor(lobby, code, hostProfile, opts) {
    this.lobby = lobby;
    this.code = code;
    this.hostId = hostProfile.clientId;
    this.gameId = opts.gameId || 'crash';
    this.totalRounds = opts.totalRounds || 5;
    this.startChips = 500;
    this.isPublic = opts.isPublic !== false;
    this.status = 'waiting'; // waiting | playing | finished
    this.players = [];
    this.spectators = [];
    this.engine = null;
    this.podium = [];
    this.chatLog = [];
    this.voiceMembers = new Map();
    this.disconnectTimers = new Map();

    this.addHuman(hostProfile, false);
    for (let i = 0; i < (opts.botCount || 0); i++) {
      this.addBot();
    }
  }

  scheduleDisconnect(clientId, onTimeout) {
    this.cancelDisconnect(clientId);
    const t = setTimeout(() => {
      this.disconnectTimers.delete(clientId);
      onTimeout();
    }, 45000);
    this.disconnectTimers.set(clientId, t);
  }

  cancelDisconnect(clientId) {
    const t = this.disconnectTimers.get(clientId);
    if (t) {
      clearTimeout(t);
      this.disconnectTimers.delete(clientId);
    }
  }

  hasHuman(clientId) {
    return (
      this.players.some((p) => !p.isBot && p.id === clientId) ||
      this.spectators.some((s) => s.id === clientId)
    );
  }

  getGameMeta() {
    return GAME_CATALOG.find((g) => g.id === this.gameId) || GAME_CATALOG[0];
  }

  humanCount() {
    return this.players.filter((p) => !p.isBot).length + this.spectators.length;
  }

  addHuman(profile, asSpectator) {
    const existingPlayer = this.players.find((p) => p.id === profile.clientId);
    if (existingPlayer) return { ok: true };
    const existingSpec = this.spectators.find((s) => s.id === profile.clientId);
    if (existingSpec) return { ok: true };

    if (!asSpectator && this.status !== 'playing' && this.players.length < 6) {
      this.players.push({
        id: profile.clientId,
        name: profile.name,
        avatar: profile.avatar,
        isBot: false,
        chips: this.startChips,
        rescues: 0,
      });
      this.broadcastToast(`👋 ${profile.avatar} ${profile.name} 加入了牌桌！`);
      return { ok: true };
    }

    if (this.spectators.length >= 12) {
      return { ok: false, reason: '觀戰席位已滿囉！' };
    }

    this.spectators.push({
      id: profile.clientId,
      name: profile.name,
      avatar: profile.avatar,
    });
    this.broadcastToast(`👀 ${profile.avatar} ${profile.name} 進入觀戰！`);
    return { ok: true };
  }

  removeHuman(clientId) {
    const pIdx = this.players.findIndex((p) => p.id === clientId && !p.isBot);
    if (pIdx !== -1) {
      const removed = this.players.splice(pIdx, 1)[0];
      this.broadcastToast(`👋 ${removed.name} 離開了牌桌`);
    }
    const sIdx = this.spectators.findIndex((s) => s.id === clientId);
    if (sIdx !== -1) {
      this.spectators.splice(sIdx, 1);
    }
    if (this.voiceMembers.delete(clientId)) {
      this.broadcast({ type: 'voice_peer_left', clientId });
    }

    if (this.hostId === clientId) {
      const nextHuman = this.players.find((p) => !p.isBot) || this.spectators[0];
      if (nextHuman) {
        this.hostId = nextHuman.id;
        this.broadcastToast(`👑 ${nextHuman.name} 成為新房主！`);
      }
    }
  }

  promoteSpectator(clientId) {
    if (this.players.length >= 6) return;
    const idx = this.spectators.findIndex((s) => s.id === clientId);
    if (idx === -1) return;
    const spec = this.spectators.splice(idx, 1)[0];
    this.players.push({
      id: spec.id,
      name: spec.name,
      avatar: spec.avatar,
      isBot: false,
      chips: this.startChips,
      rescues: 0,
    });
  }

  addBot() {
    if (this.players.length >= 6) return;
    const usedNames = new Set(this.players.map((p) => p.name));
    const candidate = BOT_PROFILES.find((b) => !usedNames.has(b.name)) || {
      name: `陪玩機器人${randInt(1, 99)}`,
      avatar: '🤖',
    };
    this.players.push({
      id: `bot_${Date.now()}_${randInt(100, 999)}`,
      name: candidate.name,
      avatar: candidate.avatar,
      isBot: true,
      chips: this.startChips,
      rescues: 0,
    });
  }

  removeBot(botId) {
    const idx = botId
      ? this.players.findIndex((p) => p.id === botId && p.isBot)
      : this.players.findLastIndex((p) => p.isBot);
    if (idx !== -1) this.players.splice(idx, 1);
  }

  startMatch() {
    if (this.engine) {
      this.engine.destroy();
      this.engine = null;
    }
    this.podium = [];
    // Reset chips for a fair multi-round match
    for (const p of this.players) {
      p.chips = this.startChips;
      p.rescues = 0;
    }
    // Auto-seat spectators if slots remain
    while (this.players.length < 6 && this.spectators.length > 0) {
      const s = this.spectators.shift();
      this.players.push({
        id: s.id,
        name: s.name,
        avatar: s.avatar,
        isBot: false,
        chips: this.startChips,
        rescues: 0,
      });
    }

    const EngineClass = GAME_ENGINES[this.gameId] || GAME_ENGINES.crash;
    this.status = 'playing';
    this.engine = new EngineClass(this);
    this.engine.start();
  }

  finishMatch() {
    if (this.engine) {
      this.engine.destroy();
      this.engine = null;
    }
    this.status = 'finished';

    // Rank players: chips minus partial rescue penalty so clean winners rank higher
    const ranked = this.players
      .map((p) => ({
        playerId: p.id,
        name: p.name,
        avatar: p.avatar,
        isBot: p.isBot,
        chips: p.chips,
        rescues: p.rescues || 0,
        score: p.chips - (p.rescues || 0) * 80,
      }))
      .sort((a, b) => b.score - a.score || b.chips - a.chips);

    const rankRewards = [320, 200, 140, 90, 70, 60];
    this.podium = ranked.map((item, idx) => {
      const baseReward = rankRewards[idx] || 60;
      const profitBonus = Math.max(0, Math.floor((item.chips - this.startChips) / 8));
      const coinReward = baseReward + profitBonus;

      if (!item.isBot) {
        const prof = this.lobby.profiles.get(item.playerId);
        if (prof) {
          prof.coins += coinReward;
          prof.gamesPlayed = (prof.gamesPlayed || 0) + 1;
          if (idx === 0) prof.wins = (prof.wins || 0) + 1;
          this.lobby.sendToClient(item.playerId, { type: 'profile_updated', profile: prof });
        }
      }
      return {
        ...item,
        rank: idx + 1,
        coinReward,
      };
    });

    this.lobby.saveProfiles();
    this.broadcastState();
    this.lobby.broadcastLobby();
  }

  resetToWaiting() {
    if (this.engine) {
      this.engine.destroy();
      this.engine = null;
    }
    this.status = 'waiting';
    this.podium = [];
    for (const p of this.players) {
      p.chips = this.startChips;
      p.rescues = 0;
    }
    while (this.players.length < 6 && this.spectators.length > 0) {
      const s = this.spectators.shift();
      this.players.push({
        id: s.id,
        name: s.name,
        avatar: s.avatar,
        isBot: false,
        chips: this.startChips,
        rescues: 0,
      });
    }
  }

  destroy() {
    for (const t of this.disconnectTimers.values()) clearTimeout(t);
    this.disconnectTimers.clear();
    if (this.engine) {
      this.engine.destroy();
      this.engine = null;
    }
  }

  getSummary() {
    const meta = this.getGameMeta();
    return {
      code: this.code,
      gameId: this.gameId,
      gameName: meta.name,
      gameEmoji: meta.emoji,
      totalRounds: this.totalRounds,
      currentRound: this.engine ? this.engine.round : 0,
      status: this.status,
      playerCount: this.players.length,
      spectatorCount: this.spectators.length,
      playersPreview: this.players.slice(0, 4).map((p) => p.avatar),
    };
  }

  getFullState() {
    return {
      type: 'room_state',
      room: {
        code: this.code,
        hostId: this.hostId,
        gameId: this.gameId,
        totalRounds: this.totalRounds,
        startChips: this.startChips,
        isPublic: this.isPublic,
        status: this.status,
        players: this.players,
        spectators: this.spectators,
        podium: this.podium,
        round: this.engine ? this.engine.round : 0,
        phase: this.engine ? this.engine.phase : 'waiting',
        timeLeft: this.engine ? this.engine.timeLeft : 0,
        chatLog: this.chatLog,
        voiceMembers: Array.from(this.voiceMembers.values()),
        game: this.engine ? this.engine.getGameState() : null,
      },
    };
  }

  pushChat(entry) {
    this.chatLog.push(entry);
    if (this.chatLog.length > 40) {
      this.chatLog.shift();
    }
  }

  broadcast(payload) {
    const str = JSON.stringify(payload);
    for (const p of this.players) {
      if (!p.isBot) {
        const ws = this.lobby.getSocketForClient(p.id);
        if (ws) ws.sendText(str);
      }
    }
    for (const s of this.spectators) {
      const ws = this.lobby.getSocketForClient(s.id);
      if (ws) ws.sendText(str);
    }
  }

  broadcastState() {
    this.broadcast(this.getFullState());
  }

  broadcastToast(text) {
    this.broadcast({ type: 'toast', text });
  }
}

module.exports = LobbyManager;
