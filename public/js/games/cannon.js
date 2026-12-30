'use strict';

window.GameRenderers = window.GameRenderers || {};

window.GameRenderers.cannon = function renderCannon(container, ctx) {
  const { room, meId, myPlayer, sendAction, playerMap, esc } = ctx;
  const g = room.game;
  if (!g) return;

  const phase = room.phase;
  const myEntry = g.entries.find((e) => e.playerId === meId);

  const phaseText =
    phase === 'betting'
      ? `💣 下注準備躲避糖果大砲！（剩 ${room.timeLeft}s）`
      : phase === 'choosing'
      ? `第 ${g.wave}/${g.maxWaves} 波（本波炸 ${g.currentBombsCount} 格，過關倍率 ${g.currentMult}x）！快選安全格！（${room.timeLeft}s）`
      : phase === 'firing'
      ? '💥 轟隆隆！糖果大砲發射啦！'
      : '🏁 本輪大砲生存戰結算！';

  const tilesHtml = Array.from({ length: 16 }, (_, idx) => {
    const isBomb = (phase === 'firing' || phase === 'round_result') && (g.bombTiles || []).includes(idx);
    const occupants = g.entries.filter((e) => e.tile === idx && (e.status === 'alive' || e.status === 'hit'));
    const isMine = myEntry && myEntry.tile === idx;
    const canPick = phase === 'choosing' && myPlayer && myEntry && myEntry.status === 'alive';

    return `
      <button class="island-tile ${isMine ? 'mine-picked' : ''} ${isBomb ? 'bombed' : ''}"
        data-cannon-tile="${idx}" ${canPick ? '' : 'disabled'}>
        <div>${isBomb ? '💥' : '🏝️'}</div>
        <div style="font-size:13px;min-height:18px;">
          ${occupants.map((o) => playerMap.get(o.playerId)?.avatar || '').join('')}
        </div>
      </button>`;
  }).join('');

  let controlsHtml = '';
  if (myPlayer && myEntry) {
    if (phase === 'betting') {
      controlsHtml = `
        <div class="bet-toolbar">
          <span>我的下注：<strong>${myEntry.bet}</strong></span>
          ${[10, 25, 50, 100].map((a) => `<button class="btn btn-soft btn-sm" data-cn2-bet="${a}">${a}</button>`).join('')}
          <button class="btn btn-mint btn-sm" id="cn2-ready">${myEntry.locked ? '✅ 已鎖定' : '💣 鎖定開戰'}</button>
        </div>`;
    } else if (phase === 'choosing' && myEntry.status === 'alive' && myEntry.wavesSurvived >= 1) {
      const prevMult = g.waveConfigs?.[myEntry.wavesSurvived - 1]?.mult || 1.5;
      const safeWin = Math.floor(myEntry.bet * prevMult);
      controlsHtml = `
        <div class="bet-toolbar">
          <button class="btn btn-sunny" id="cn2-cashout">🪂 帶走目前獎金 (${prevMult}x = +${safeWin})</button>
        </div>`;
    }
  }

  const playersHtml = g.entries
    .map((e) => {
      const p = playerMap.get(e.playerId);
      if (!p) return '';
      const cls = e.status === 'cashed' ? 'win' : e.status === 'hit' ? 'lose' : '';
      let txt = `下注 ${e.bet}`;
      if (e.status === 'alive') txt = e.tile !== null ? `🏝️ 已躲進第 ${e.tile + 1} 格` : '⏳ 選格躲避中...';
      else if (e.status === 'cashed') txt = `🪂 安全帶走 +${e.payout}`;
      else if (e.status === 'hit') txt = `💥 被炸飛了！`;
      return `
        <div class="status-chip-card ${cls}">
          <div><strong>${p.avatar} ${esc(p.name)}</strong></div>
          <div style="margin-top:4px;">${txt}</div>
        </div>`;
    })
    .join('');

  container.innerHTML = `
    <div class="game-header-bar">
      <div class="phase-banner">${phaseText}</div>
    </div>
    <div class="grid-4x4">${tilesHtml}</div>
    ${controlsHtml}
    <div class="player-status-grid">${playersHtml}</div>
  `;

  container.querySelectorAll('[data-cn2-bet]').forEach((btn) => {
    btn.onclick = () => { window.PartySound.pop(); sendAction({ op: 'bet', amount: Number(btn.dataset.cn2Bet) }); };
  });
  const readyBtn = container.querySelector('#cn2-ready');
  if (readyBtn) readyBtn.onclick = () => { window.PartySound.pop(); sendAction({ op: 'ready' }); };
  const cashBtn = container.querySelector('#cn2-cashout');
  if (cashBtn) cashBtn.onclick = () => { window.PartySound.coin(); sendAction({ op: 'cashout' }); };
  container.querySelectorAll('[data-cannon-tile]').forEach((btn) => {
    btn.onclick = () => { window.PartySound.pop(); sendAction({ op: 'pick', tile: Number(btn.dataset.cannonTile) }); };
  });
};
