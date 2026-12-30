'use strict';

window.GameRenderers = window.GameRenderers || {};

window.GameRenderers.treasure = function renderTreasure(container, ctx) {
  const { room, meId, myPlayer, sendAction, playerMap, esc } = ctx;
  const g = room.game;
  if (!g) return;

  const phase = room.phase;
  const myEntry = g.entries.find((e) => e.playerId === meId);

  const phaseText =
    phase === 'betting'
      ? `⛏️ 投入探險費準備挖寶！（剩 ${room.timeLeft}s）`
      : phase === 'digging'
      ? `第 ${g.step}/${g.maxSteps} 次挖掘：搶先點擊未被挖開的格子！（${room.timeLeft}s）`
      : phase === 'revealing'
      ? '✨ 鏟子開挖中！看看大家挖到了什麼寶藏！'
      : '🏁 本輪藏寶圖探險結束！';

  const gridHtml = (g.tiles || [])
    .map((t) => {
      const claimer = t.claimedBy ? playerMap.get(t.claimedBy) : null;
      const owner = t.ownerId ? playerMap.get(t.ownerId) : null;
      const isMine = t.claimedBy === meId;
      const canDig =
        phase === 'digging' &&
        myPlayer &&
        myEntry &&
        myEntry.status === 'active' &&
        !t.revealed &&
        (!t.claimedBy || t.claimedBy === meId);

      if (t.revealed && t.item) {
        const isTrap = t.item.kind === 'trap';
        return `
          <div class="island-tile revealed ${isTrap ? 'bombed' : ''}" title="${esc(t.item.label)}">
            <div>${t.item.emoji}</div>
            <div style="font-size:11px;">${owner ? owner.avatar : ''} ${t.item.bonus > 0 ? `+${t.item.bonus}x` : '陷阱!'}</div>
          </div>`;
      }

      return `
        <button class="island-tile ${isMine ? 'mine-picked' : ''}" data-dig-tile="${t.id}" ${canDig ? '' : 'disabled'}>
          <div>${claimer ? claimer.avatar : '🟨'}</div>
          <div style="font-size:11px;color:#8b7364;">${claimer ? '鎖定' : '挖!'}</div>
        </button>`;
    })
    .join('');

  let controlsHtml = '';
  if (myPlayer && myEntry) {
    if (phase === 'betting') {
      controlsHtml = `
        <div class="bet-toolbar">
          <span>探險費用：<strong>${myEntry.bet}</strong></span>
          ${[10, 25, 50, 100].map((a) => `<button class="btn btn-soft btn-sm" data-tr-bet="${a}">${a}</button>`).join('')}
          <button class="btn btn-mint btn-sm" id="tr-ready">${myEntry.locked ? '✅ 已鎖定' : '⛏️ 出發探險'}</button>
        </div>`;
    } else if (phase === 'digging' && myEntry.status === 'active' && myEntry.digsDone >= 1) {
      const est = Math.floor(myEntry.bet * myEntry.mult);
      controlsHtml = `
        <div class="bet-toolbar">
          <button class="btn btn-sunny" id="tr-cashout">🎒 帶寶藏回營！(${myEntry.mult}x = +${est})</button>
        </div>`;
    }
  }

  const playersHtml = g.entries
    .map((e) => {
      const p = playerMap.get(e.playerId);
      if (!p) return '';
      const cls = e.status === 'cashed' ? 'win' : e.status === 'trapped' ? 'lose' : '';
      let txt = `投入 ${e.bet}`;
      if (e.status === 'active') txt = `💎 目前 ${e.mult}x ｜ ${e.pickedTile !== null ? '已選格' : '挑格中'}`;
      else if (e.status === 'cashed') txt = `🎒 滿載而歸 +${e.payout}`;
      else if (e.status === 'trapped') txt = `🪤 踩到地鼠陷阱！`;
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
    <div class="grid-5x5">${gridHtml}</div>
    ${controlsHtml}
    <div class="player-status-grid">${playersHtml}</div>
  `;

  container.querySelectorAll('[data-tr-bet]').forEach((btn) => {
    btn.onclick = () => { window.PartySound.pop(); sendAction({ op: 'bet', amount: Number(btn.dataset.trBet) }); };
  });
  const readyBtn = container.querySelector('#tr-ready');
  if (readyBtn) readyBtn.onclick = () => { window.PartySound.pop(); sendAction({ op: 'ready' }); };
  const cashBtn = container.querySelector('#tr-cashout');
  if (cashBtn) cashBtn.onclick = () => { window.PartySound.coin(); sendAction({ op: 'cashout' }); };
  container.querySelectorAll('[data-dig-tile]').forEach((btn) => {
    btn.onclick = () => { window.PartySound.pop(); sendAction({ op: 'dig', tile: Number(btn.dataset.digTile) }); };
  });
};
