'use strict';

(() => {
  const state = {
    ws: null,
    connected: false,
    authed: false,
    clientId: '',
    profile: {
      name: '小玩家',
      avatar: '🐻',
      coins: 1000,
    },
    catalog: [],
    avatars: ['🐻', '🐱', '🐰', '🐶', '🦊', '🐼', '🐨', '🐸', '🦁', '🐧', '🐤', '🦄'],
    reactions: ['🎉', '😂', '😱', '🔥', '👏', '💸', '🍀', '😈'],
    lobby: { rooms: [], leaderboard: [], onlineCount: 1 },
    room: null,
    createGameId: 'crash',
    createRounds: 5,
    createBots: 2,
    renderedChatIds: new Set(),
    pendingQueue: [],
    pendingJoinCode: new URLSearchParams(window.location.search).get('room') || '',
  };

  try {
    state.clientId = localStorage.getItem('party_client_id') || '';
    state.profile.name = localStorage.getItem('party_name') || '小玩家';
    state.profile.avatar = localStorage.getItem('party_avatar') || '🐻';
    if (!state.clientId) {
      state.clientId = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      localStorage.setItem('party_client_id', state.clientId);
    }
  } catch (_) {
    state.clientId = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  }

  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(text) {
    const box = $('toast-container');
    const el = document.createElement('div');
    el.className = 'toast-item';
    el.textContent = text;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  window.spawnConfetti = function spawnConfetti(count = 28) {
    const colors = ['#FF7B6B', '#FFD147', '#4ECDC4', '#5EB8FF', '#F783AC', '#A78BFA'];
    for (let i = 0; i < count; i++) {
      const el = document.createElement('div');
      el.className = 'confetti-piece';
      el.style.left = `${Math.random() * 100}vw`;
      el.style.background = colors[i % colors.length];
      el.style.animationDuration = `${1.6 + Math.random() * 1.4}s`;
      el.style.animationDelay = `${Math.random() * 0.25}s`;
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 3300);
    }
  };

  function sendRaw(obj) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  function send(obj) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN && state.authed) {
      state.ws.send(JSON.stringify(obj));
      return true;
    }
    // Queue important actions if server is waking up / reconnecting
    if (obj && obj.type && obj.type !== 'ping') {
      state.pendingQueue.push(obj);
      if (state.pendingQueue.length > 5) state.pendingQueue.shift();
      showToast('⏳ 正在連線伺服器，連線後自動為您執行...');
      if (!state.ws || state.ws.readyState === WebSocket.CLOSED || state.ws.readyState === WebSocket.CLOSING) {
        connect();
      }
    }
    return false;
  }

  let reconnectTimer = null;
  let keepaliveTimer = null;

  function connect() {
    if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}`);
    state.ws = ws;
    state.authed = false;

    ws.onopen = () => {
      state.connected = true;
      updateConnPill();
      sendRaw({
        type: 'auth',
        clientId: state.clientId,
        name: state.profile.name,
        avatar: state.profile.avatar,
        reconnectRoomCode: state.room ? state.room.code : '',
      });
    };

    ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch (_) {
        return;
      }
      handleServerMessage(msg);
    };

    ws.onclose = () => {
      state.connected = false;
      state.authed = false;
      updateConnPill();
      if (window.PartyVoice) window.PartyVoice.leave(true);
      if (!reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, 1800);
      }
    };
  }

  if (!keepaliveTimer) {
    keepaliveTimer = setInterval(() => {
      if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        sendRaw({ type: 'ping' });
      }
    }, 20000);
  }

  function updateConnPill() {
    const pill = $('conn-pill');
    const txt = $('conn-text');
    if (state.connected) {
      pill.classList.add('online');
      pill.classList.remove('offline');
      txt.textContent = '已連線';
    } else {
      pill.classList.add('offline');
      pill.classList.remove('online');
      txt.textContent = '重連中...';
    }
  }

  function handleServerMessage(msg) {
    switch (msg.type) {
      case 'welcome':
        state.authed = true;
        state.profile = msg.profile;
        state.catalog = msg.catalog || [];
        state.avatars = msg.avatars || state.avatars;
        state.reactions = msg.reactions || state.reactions;
        saveLocalProfile();
        renderHeader();
        renderCatalog();
        renderReactionBar();
        if (state.pendingJoinCode) {
          const code = state.pendingJoinCode;
          state.pendingJoinCode = '';
          send({ type: 'join_room', code });
        }
        while (state.pendingQueue.length > 0) {
          const queued = state.pendingQueue.shift();
          sendRaw(queued);
        }
        break;

      case 'profile_updated':
        state.profile = msg.profile;
        saveLocalProfile();
        renderHeader();
        break;

      case 'lobby_state':
        state.lobby = msg;
        renderLobbyLists();
        break;

      case 'room_state': {
        const prevPhase = state.room?.phase;
        const prevStatus = state.room?.status;
        const prevTime = state.room?.timeLeft;
        state.room = msg.room;
        if (prevPhase !== state.room.phase) {
          if (state.room.phase === 'rolling') window.PartySound.dice();
          else if (state.room.phase === 'flipping' || state.room.phase === 'revealing') window.PartySound.flip();
          else if (state.room.phase === 'dealer_turn') window.PartySound.card();
          else if (state.room.phase === 'firing') window.PartySound.boom();
          else if (state.room.phase === 'round_result') {
            if (state.room.gameId === 'crash') window.PartySound.boom();
            else window.PartySound.cheer();
          }
        } else if (
          state.room.status === 'playing' &&
          state.room.timeLeft > 0 &&
          state.room.timeLeft <= 3 &&
          prevTime !== state.room.timeLeft
        ) {
          window.PartySound.tick();
        }
        if (prevStatus !== 'finished' && state.room.status === 'finished') {
          window.PartySound.win();
          window.spawnConfetti(36);
        }
        if (window.PartyVoice) {
          window.PartyVoice.syncMembers(state.room.voiceMembers || [], state.clientId);
        }
        renderRoom();
        break;
      }

      case 'left_room':
        state.room = null;
        state.renderedChatIds.clear();
        if (window.PartyVoice) window.PartyVoice.leave(true);
        $('chat-messages').innerHTML = '<div class="chat-sys">歡迎來到牌桌！本對話框已開啟安全過濾（禁止色情、不當言詞、廣告及連結）</div>';
        renderViewSwitch();
        break;

      case 'voice_peer_joined':
        if (window.PartyVoice) window.PartyVoice.handlePeerJoined(msg.clientId, state.clientId);
        if (msg.clientId !== state.clientId) {
          showToast(`🎙️ ${msg.name} 加入了語音通話`);
        }
        break;

      case 'voice_peer_left':
        if (window.PartyVoice) window.PartyVoice.handlePeerLeft(msg.clientId);
        break;

      case 'voice_signal':
        if (window.PartyVoice) window.PartyVoice.handleSignal(msg.fromId, msg.signal);
        break;

      case 'voice_speaking': {
        const seatEl = document.querySelector(`[data-seat-id="${msg.clientId}"]`);
        if (seatEl) seatEl.classList.toggle('is-speaking', Boolean(msg.speaking));
        const chipEl = document.querySelector(`[data-voice-chip="${msg.clientId}"]`);
        if (chipEl) chipEl.classList.toggle('is-speaking', Boolean(msg.speaking));
        break;
      }

      case 'toast':
        showToast(msg.text);
        break;

      case 'reaction':
        showFloatingReaction(msg.fromId, msg.emoji);
        appendChatLine(`${msg.fromName} 送出了 ${msg.emoji}`, true);
        break;

      case 'chat':
        appendUserChat(msg);
        if (msg.fromId !== state.clientId) {
          window.PartySound.click();
        }
        break;

      case 'chat_blocked':
        window.PartySound.boom();
        appendBlockedNotice(msg.reason || '訊息未通過安全過濾');
        showToast(`🛡️ ${msg.reason || '訊息未通過安全過濾'}`);
        break;
    }
  }

  function saveLocalProfile() {
    try {
      localStorage.setItem('party_name', state.profile.name);
      localStorage.setItem('party_avatar', state.profile.avatar);
    } catch (_) {}
  }

  function renderHeader() {
    $('header-avatar').textContent = state.profile.avatar;
    $('header-name').textContent = state.profile.name;
    $('header-coins').textContent = state.profile.coins;
    if (state.profile.coins < 100) {
      $('btn-bailout').classList.remove('hidden');
    } else {
      $('btn-bailout').classList.add('hidden');
    }
  }

  function renderCatalog() {
    const grid = $('catalog-grid');
    grid.innerHTML = state.catalog
      .map(
        (g) => `
      <div class="game-card">
        <div>
          <div class="game-card-top">
            <div class="game-icon-bubble" style="background:${g.bg};border:2px solid ${g.color};">${g.emoji}</div>
            <div>
              <div class="game-card-title">${esc(g.name)}</div>
              <div class="game-card-sub">${esc(g.subtitle)}</div>
            </div>
          </div>
          <p class="game-card-tagline">${esc(g.tagline)}</p>
        </div>
        <div class="game-card-actions">
          <button class="btn btn-soft btn-sm" data-rule-id="${g.id}">📖 規則</button>
          <button class="btn btn-primary btn-sm" data-create-id="${g.id}">🎲 開一桌</button>
        </div>
      </div>`
      )
      .join('');

    grid.querySelectorAll('[data-rule-id]').forEach((btn) => {
      btn.onclick = () => openRulesModal(btn.dataset.ruleId);
    });
    grid.querySelectorAll('[data-create-id]').forEach((btn) => {
      btn.onclick = () => openCreateModal(btn.dataset.createId);
    });
  }

  function renderLobbyLists() {
    $('online-count').textContent = state.lobby.onlineCount || 1;
    const rooms = state.lobby.rooms || [];
    $('open-rooms-count').textContent = rooms.length;

    const listEl = $('open-rooms-list');
    if (rooms.length === 0) {
      listEl.innerHTML = '<div class="empty-tip">目前還沒有公開牌桌，快從左邊開一桌當房主吧！</div>';
    } else {
      listEl.innerHTML = rooms
        .map(
          (r) => `
        <div class="open-room-item">
          <div class="open-room-row">
            <strong>${r.gameEmoji} ${esc(r.gameName)} <span style="color:#8b7364;font-size:12px;">#${r.code}</span></strong>
            <span class="round-pill" style="padding:2px 8px;font-size:11px;">
              ${r.status === 'playing' ? `第 ${r.currentRound}/${r.totalRounds} 輪` : `${r.totalRounds} 輪・等待中`}
            </span>
          </div>
          <div class="open-room-meta">
            ${(r.playersPreview || []).join(' ')} (${r.playerCount}/6 人)
            ${r.spectatorCount > 0 ? ` ・ 👀 ${r.spectatorCount}` : ''}
          </div>
          <div class="open-room-row">
            ${
              r.status !== 'playing' && r.playerCount < 6
                ? `<button class="btn btn-primary btn-sm" style="flex:1;" data-join-room="${r.code}">入座開玩</button>`
                : `<button class="btn btn-soft btn-sm" style="flex:1;" data-spectate-room="${r.code}">👀 旁觀戰況</button>`
            }
          </div>
        </div>`
        )
        .join('');

      listEl.querySelectorAll('[data-join-room]').forEach((btn) => {
        btn.onclick = () => send({ type: 'join_room', code: btn.dataset.joinRoom });
      });
      listEl.querySelectorAll('[data-spectate-room]').forEach((btn) => {
        btn.onclick = () => send({ type: 'join_room', code: btn.dataset.spectateRoom, asSpectator: true });
      });
    }

    const lb = state.lobby.leaderboard || [];
    const medals = ['🥇', '🥈', '🥉'];
    $('leaderboard-list').innerHTML =
      lb.length === 0
        ? '<div class="empty-tip">尚無排名資料</div>'
        : lb
            .map(
              (u, i) => `
          <div class="leaderboard-item">
            <div class="leaderboard-left">
              <span>${medals[i] || `${i + 1}.`}</span>
              <span>${u.avatar}</span>
              <span>${esc(u.name)}</span>
            </div>
            <div class="leaderboard-coins">🪙 ${u.coins}</div>
          </div>`
            )
            .join('');
  }

  function renderViewSwitch() {
    if (state.room) {
      $('lobby-view').classList.add('hidden');
      $('room-view').classList.remove('hidden');
    } else {
      $('room-view').classList.add('hidden');
      $('lobby-view').classList.remove('hidden');
    }
  }

  function renderRoom() {
    renderViewSwitch();
    const room = state.room;
    if (!room) return;

    const meta = state.catalog.find((g) => g.id === room.gameId) || {
      id: room.gameId,
      name: room.gameId,
      subtitle: '',
      emoji: '🎲',
      rules: '',
    };

    $('room-code-text').textContent = room.code;
    $('room-game-emoji').textContent = meta.emoji;
    $('room-game-name').textContent = meta.name;
    $('room-spec-count').textContent = `👀 ${room.spectators.length} 觀戰`;

    if (Array.isArray(room.chatLog)) {
      for (const entry of room.chatLog) {
        appendUserChat(entry);
      }
    }

    if (room.status === 'playing') {
      $('room-round-pill').textContent = `第 ${room.round} / ${room.totalRounds} 輪`;
    } else if (room.status === 'finished') {
      $('room-round-pill').textContent = '總結算完成';
    } else {
      $('room-round-pill').textContent = `共 ${room.totalRounds} 輪・等待開局`;
    }

    if (room.status === 'playing' && room.timeLeft > 0) {
      $('room-timer-pill').classList.remove('hidden');
      $('room-timer-text').textContent = room.timeLeft;
    } else {
      $('room-timer-pill').classList.add('hidden');
    }

    // Seats strip
    const turnId = room.game?.currentTurnId;
    const voiceMap = new Map((room.voiceMembers || []).map((v) => [v.clientId, v]));
    $('seats-strip').innerHTML = room.players
      .map((p) => {
        const isMe = p.id === state.clientId;
        const isHost = p.id === room.hostId;
        const isTurn = turnId === p.id;
        const vm = voiceMap.get(p.id);
        const voiceIcon = vm ? (vm.muted ? '🔇' : '🎙️') : '';
        return `
          <div class="seat-card ${isMe ? 'is-me' : ''} ${isTurn ? 'is-turn' : ''} ${vm?.speaking ? 'is-speaking' : ''}" data-seat-id="${p.id}">
            <div class="seat-avatar">${p.avatar}</div>
            <div class="seat-info">
              <div class="seat-name">${esc(p.name)} ${isMe ? '(你)' : ''} ${voiceIcon}</div>
              <div class="seat-chips">🪙 ${p.chips}</div>
            </div>
            ${isHost ? '<span class="seat-badge">👑 房主</span>' : p.isBot ? '<span class="seat-badge">🤖 電腦</span>' : ''}
          </div>`;
      })
      .join('');

    renderVoiceBar();

    const isHost = room.hostId === state.clientId;
    const myPlayer = room.players.find((p) => p.id === state.clientId) || null;
    const isSpectator = room.spectators.some((s) => s.id === state.clientId);

    // Sub-panels
    $('waiting-panel').classList.add('hidden');
    $('game-stage').classList.add('hidden');
    $('podium-panel').classList.add('hidden');

    if (room.status === 'waiting') {
      $('waiting-panel').classList.remove('hidden');
      $('waiting-emoji').textContent = meta.emoji;
      $('waiting-title').textContent = `${meta.name} — ${meta.subtitle}`;
      $('waiting-desc').textContent = meta.rules;

      if (isSpectator && room.players.length < 6) {
        $('spectator-seat-banner').classList.remove('hidden');
      } else {
        $('spectator-seat-banner').classList.add('hidden');
      }

      if (isHost) {
        $('host-controls').classList.remove('hidden');
        $('guest-wait-notice').classList.add('hidden');
        renderHostControls(room);
      } else {
        $('host-controls').classList.add('hidden');
        $('guest-wait-notice').classList.remove('hidden');
      }
    } else if (room.status === 'playing') {
      $('game-stage').classList.remove('hidden');
      const renderer = window.GameRenderers?.[room.gameId];
      if (renderer) {
        const playerMap = new Map(room.players.map((p) => [p.id, p]));
        renderer($('game-stage'), {
          room,
          meId: state.clientId,
          myPlayer,
          playerMap,
          esc,
          sendAction: (action) => send({ type: 'game_action', action }),
        });
      }
    } else if (room.status === 'finished') {
      $('podium-panel').classList.remove('hidden');
      renderPodium(room, isHost);
    }
  }

  function renderVoiceBar() {
    const row = $('voice-controls-row');
    const membersRow = $('voice-members-row');
    if (!row || !membersRow || !state.room) return;

    const voiceList = state.room.voiceMembers || [];
    const inVoice = window.PartyVoice && window.PartyVoice.isActive();
    const isMuted = window.PartyVoice && window.PartyVoice.isMuted();
    const isDeaf = window.PartyVoice && window.PartyVoice.isDeafened();

    if (!inVoice) {
      row.innerHTML = `
        <button type="button" class="btn btn-mint btn-sm" id="btn-voice-join" style="flex:1;">🎙️ 加入語音通話</button>
        <span style="font-size:12px;font-weight:800;color:#2b8a3e;">${voiceList.length > 0 ? `${voiceList.length} 人通話中` : '即時語音'}</span>
      `;
      const joinBtn = $('btn-voice-join');
      if (joinBtn) {
        joinBtn.onclick = async () => {
          window.PartySound.pop();
          const res = await window.PartyVoice.join(() => state.clientId);
          if (!res.ok) showToast(`⚠️ ${res.reason}`);
        };
      }
    } else {
      row.innerHTML = `
        <button type="button" class="btn ${isMuted ? 'btn-soft' : 'btn-mint'} btn-sm" id="btn-voice-mute">
          ${isMuted ? '🔇 已靜音' : '🎙️ 麥克風開'}
        </button>
        <button type="button" class="btn ${isDeaf ? 'btn-soft' : 'btn-sky'} btn-sm" id="btn-voice-deaf" title="靜音/開啟他人語音">
          ${isDeaf ? '🔕 聽筒關' : '🎧 聽筒開'}
        </button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-voice-leave">📞 退出</button>
      `;
      $('btn-voice-mute').onclick = () => {
        window.PartySound.click();
        window.PartyVoice.toggleMute();
      };
      $('btn-voice-deaf').onclick = () => {
        window.PartySound.click();
        window.PartyVoice.toggleDeafen();
      };
      $('btn-voice-leave').onclick = () => {
        window.PartySound.click();
        window.PartyVoice.leave(false);
      };
    }

    if (voiceList.length === 0) {
      membersRow.innerHTML = '';
      return;
    }

    const allPeople = [...(state.room.players || []), ...(state.room.spectators || [])];
    const pMap = new Map(allPeople.map((p) => [p.id, p]));
    membersRow.innerHTML = voiceList
      .map((vm) => {
        const person = pMap.get(vm.clientId);
        if (!person) return '';
        const isMe = vm.clientId === state.clientId;
        const localMuted = !isMe && window.PartyVoice && window.PartyVoice.isPeerLocallyMuted(vm.clientId);
        return `
          <button type="button" class="voice-member-chip ${vm.speaking ? 'is-speaking' : ''} ${vm.muted || localMuted ? 'is-muted' : ''}"
            data-voice-chip="${vm.clientId}"
            title="${isMe ? '你的麥克風狀態' : '點擊可單獨靜音/取消靜音此人'}">
            <span>${person.avatar}</span>
            <span>${esc(person.name)}</span>
            <span>${vm.muted || localMuted ? '🔇' : '🔊'}</span>
          </button>`;
      })
      .join('');

    membersRow.querySelectorAll('[data-voice-chip]').forEach((btn) => {
      const pid = btn.dataset.voiceChip;
      if (pid === state.clientId) return;
      btn.onclick = () => {
        window.PartySound.click();
        window.PartyVoice.toggleLocalPeerMute(pid);
        renderVoiceBar();
      };
    });
  }

  function renderHostControls(room) {
    $('host-game-picker').innerHTML = state.catalog
      .map(
        (g) => `
      <button class="mini-game-btn ${room.gameId === g.id ? 'active' : ''}" data-switch-game="${g.id}">
        <span>${g.emoji}</span><span>${esc(g.name)}</span>
      </button>`
      )
      .join('');

    $('host-game-picker').querySelectorAll('[data-switch-game]').forEach((btn) => {
      btn.onclick = () => {
        window.PartySound.pop();
        send({ type: 'update_room', gameId: btn.dataset.switchGame });
      };
    });

    $('host-rounds-picker').querySelectorAll('[data-rounds]').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.rounds) === room.totalRounds);
      btn.onclick = () => {
        window.PartySound.pop();
        send({ type: 'update_room', totalRounds: Number(btn.dataset.rounds) });
      };
    });

    const pubBtn = $('btn-toggle-public');
    pubBtn.classList.toggle('active', room.isPublic);
    pubBtn.textContent = room.isPublic ? '🔓 公開牌桌' : '🔒 僅限房號加入';
    pubBtn.onclick = () => {
      window.PartySound.pop();
      send({ type: 'update_room', isPublic: !room.isPublic });
    };
  }

  function renderPodium(room, isHost) {
    const medals = ['🥇', '🥈', '🥉'];
    $('podium-list').innerHTML = (room.podium || [])
      .map(
        (row) => `
      <div class="podium-row rank-${row.rank}">
        <div style="display:flex;align-items:center;gap:10px;font-weight:900;">
          <span style="font-size:22px;">${medals[row.rank - 1] || `#${row.rank}`}</span>
          <span style="font-size:24px;">${row.avatar}</span>
          <span>${esc(row.name)} ${row.isBot ? '🤖' : ''}</span>
        </div>
        <div style="text-align:right;">
          <div style="font-weight:900;">桌內籌碼：${row.chips}</div>
          ${!row.isBot ? `<div style="font-size:12px;color:#2b8a3e;font-weight:800;">大廳金幣 +${row.coinReward}</div>` : ''}
        </div>
      </div>`
      )
      .join('');

    $('podium-actions').innerHTML = isHost
      ? `
        <button class="btn btn-primary btn-lg" id="btn-play-again">🔄 同遊戲再來一局</button>
        <button class="btn btn-soft btn-lg" id="btn-back-waiting">🎮 換款遊戲 / 調整設定</button>`
      : `<div class="guest-wait-notice" style="padding:14px 20px;">等待房主決定再來一局或切換下一款遊戲～</div>`;

    const againBtn = $('btn-play-again');
    if (againBtn) againBtn.onclick = () => send({ type: 'start_game' });
    const waitBtn = $('btn-back-waiting');
    if (waitBtn) waitBtn.onclick = () => send({ type: 'back_to_waiting' });
  }

  function renderReactionBar() {
    $('reaction-bar').innerHTML = state.reactions
      .map((em) => `<button class="react-btn" data-react="${em}">${em}</button>`)
      .join('');
    $('reaction-bar').querySelectorAll('[data-react]').forEach((btn) => {
      btn.onclick = () => {
        window.PartySound.pop();
        send({ type: 'reaction', emoji: btn.dataset.react });
      };
    });
  }

  function showFloatingReaction(fromId, emoji) {
    const seat = document.querySelector(`[data-seat-id="${fromId}"]`);
    if (!seat) return;
    const el = document.createElement('div');
    el.className = 'floating-reaction';
    el.textContent = emoji;
    seat.appendChild(el);
    setTimeout(() => el.remove(), 1650);
  }

  function appendChatLine(text, isSys) {
    const box = $('chat-messages');
    const div = document.createElement('div');
    div.className = isSys ? 'chat-sys' : 'chat-line';
    div.textContent = text;
    box.appendChild(div);
    while (box.children.length > 70) {
      box.removeChild(box.firstChild);
    }
    box.scrollTop = box.scrollHeight;
  }

  function appendBlockedNotice(reason) {
    const box = $('chat-messages');
    const div = document.createElement('div');
    div.className = 'chat-blocked';
    div.textContent = `🛡️ 系統攔截：${reason}`;
    box.appendChild(div);
    while (box.children.length > 70) {
      box.removeChild(box.firstChild);
    }
    box.scrollTop = box.scrollHeight;
  }

  function appendUserChat(entry) {
    if (!entry) return;
    if (entry.id && state.renderedChatIds.has(entry.id)) return;
    if (entry.id) state.renderedChatIds.add(entry.id);

    const box = $('chat-messages');
    const isMe = entry.fromId === state.clientId;
    const row = document.createElement('div');
    row.className = `chat-bubble-row ${isMe ? 'me' : 'other'}`;

    const meta = document.createElement('div');
    meta.className = 'chat-meta';
    const d = entry.ts ? new Date(entry.ts) : new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    meta.textContent = `${entry.avatar || '🐻'} ${entry.fromName}${entry.isHost ? ' 👑' : ''} · ${hh}:${mm}`;

    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble';
    bubble.textContent = entry.text;

    row.appendChild(meta);
    row.appendChild(bubble);
    box.appendChild(row);
    while (box.children.length > 70) {
      box.removeChild(box.firstChild);
    }
    box.scrollTop = box.scrollHeight;
  }

  // Modals
  function openCreateModal(gameId) {
    const meta = state.catalog.find((g) => g.id === gameId);
    if (!meta) return;
    state.createGameId = gameId;
    state.createRounds = meta.defaultRounds || 5;
    $('create-modal-title').textContent = `${meta.emoji} 開設「${meta.name}」牌桌`;
    $('create-modal-rules').textContent = meta.rules;
    $('modal-create').classList.remove('hidden');
  }

  function openRulesModal(gameId) {
    const meta = state.catalog.find((g) => g.id === gameId);
    if (!meta) return;
    $('rules-modal-title').textContent = `${meta.emoji} ${meta.name}（${meta.subtitle}）`;
    $('rules-modal-body').textContent = meta.rules;
    $('modal-rules').classList.remove('hidden');
  }

  function openProfileModal() {
    $('profile-name-input').value = state.profile.name;
    let pickedAvatar = state.profile.avatar;
    const picker = $('avatar-picker');
    const draw = () => {
      picker.innerHTML = state.avatars
        .map((av) => `<button type="button" class="avatar-opt ${av === pickedAvatar ? 'active' : ''}" data-av="${av}">${av}</button>`)
        .join('');
      picker.querySelectorAll('[data-av]').forEach((btn) => {
        btn.onclick = () => {
          pickedAvatar = btn.dataset.av;
          draw();
        };
      });
    };
    draw();
    $('btn-save-profile').onclick = () => {
      const name = $('profile-name-input').value.trim() || '小玩家';
      send({ type: 'update_profile', name, avatar: pickedAvatar });
      $('modal-profile').classList.add('hidden');
      showToast('🐾 角色設定已更新！');
    };
    $('modal-profile').classList.remove('hidden');
  }

  // Bind Static Events
  function initUI() {
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.onclick = () => $(btn.dataset.close).classList.add('hidden');
    });

    $('btn-sound').onclick = () => {
      const muted = window.PartySound.toggleMute();
      $('btn-sound').textContent = muted ? '🔇' : '🔊';
    };
    $('btn-sound').textContent = window.PartySound.isMuted() ? '🔇' : '🔊';

    $('btn-edit-profile').onclick = openProfileModal;
    $('btn-bailout').onclick = () => {
      window.PartySound.heart();
      window.spawnConfetti(16);
      send({ type: 'claim_bailout' });
    };

    $('btn-join-code').onclick = () => {
      const code = $('join-code-input').value.trim();
      if (!code) return showToast('請輸入房號喔！');
      send({ type: 'join_room', code });
    };
    $('btn-spectate-code').onclick = () => {
      const code = $('join-code-input').value.trim();
      if (!code) return showToast('請輸入房號喔！');
      send({ type: 'join_room', code, asSpectator: true });
    };

    // Create room modal groups
    $('create-rounds-group').querySelectorAll('[data-val]').forEach((btn) => {
      btn.onclick = () => {
        state.createRounds = Number(btn.dataset.val);
        $('create-rounds-group').querySelectorAll('[data-val]').forEach((b) => b.classList.toggle('active', b === btn));
      };
    });
    $('create-bots-group').querySelectorAll('[data-val]').forEach((btn) => {
      btn.onclick = () => {
        state.createBots = Number(btn.dataset.val);
        $('create-bots-group').querySelectorAll('[data-val]').forEach((b) => b.classList.toggle('active', b === btn));
      };
    });
    $('btn-confirm-create').onclick = () => {
      window.PartySound.pop();
      $('modal-create').classList.add('hidden');
      send({
        type: 'create_room',
        gameId: state.createGameId,
        totalRounds: state.createRounds,
        botCount: state.createBots,
        isPublic: $('create-public-check').checked,
      });
    };

    // Room buttons
    $('btn-leave-room').onclick = () => send({ type: 'leave_room' });
    $('brand-home').onclick = () => {
      if (state.room) send({ type: 'leave_room' });
    };
    $('btn-copy-room').onclick = () => {
      if (!state.room) return;
      const url = `${window.location.origin}/?room=${state.room.code}`;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url).catch(() => {});
      }
      showToast(`📋 已複製邀請連結（房號 ${state.room.code}）！`);
    };
    $('btn-show-rules').onclick = () => {
      if (state.room) openRulesModal(state.room.gameId);
    };
    $('btn-add-bot').onclick = () => { window.PartySound.pop(); send({ type: 'add_bot' }); };
    $('btn-remove-bot').onclick = () => { window.PartySound.pop(); send({ type: 'remove_bot' }); };
    $('btn-start-match').onclick = () => { window.PartySound.win(); send({ type: 'start_game' }); };
    $('btn-take-seat').onclick = () => { window.PartySound.pop(); send({ type: 'take_seat' }); };

    $('chat-form').onsubmit = (e) => {
      e.preventDefault();
      const text = $('chat-input').value.trim();
      if (!text) return;
      $('chat-input').value = '';
      send({ type: 'chat', text });
    };

    document.querySelectorAll('[data-phrase]').forEach((btn) => {
      btn.onclick = () => {
        window.PartySound.pop();
        send({ type: 'chat', text: btn.dataset.phrase });
      };
    });

    const refreshBtn = $('btn-refresh-lobby');
    if (refreshBtn) {
      refreshBtn.onclick = () => {
        window.PartySound.pop();
        send({ type: 'get_lobby' });
        showToast('🔄 已刷新最新公開牌桌！');
      };
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
        connect();
      } else if (state.room) {
        sendRaw({ type: 'get_room' });
      } else {
        sendRaw({ type: 'get_lobby' });
      }
    });
  }

  if (window.PartyVoice) {
    window.PartyVoice.init({
      send,
      getClientId: () => state.clientId,
      onStatusChange: renderVoiceBar,
    });
  }
  initUI();
  $('catalog-grid').innerHTML = '<div class="empty-tip" style="grid-column:1/-1;">⏳ 正在連線遊戲大廳（若雲端主機剛喚醒約需 10～20 秒）...</div>';
  connect();
})();
