'use strict';

window.GameRenderers = window.GameRenderers || {};

function renderCardHtml(card) {
  if (!card || card.hidden) {
    return `<div class="playing-card back">?</div>`;
  }
  return `<div class="playing-card ${card.isRed ? 'red' : ''}"><div>${card.rank}</div><div style="font-size:15px;">${card.suit}</div></div>`;
}

window.GameRenderers.blackjack = function renderBlackjack(container, ctx) {
  const { room, meId, myPlayer, sendAction, playerMap, esc } = ctx;
  const g = room.game;
  if (!g) return;

  const phase = room.phase;
  const myHand = g.hands.find((h) => h.playerId === meId);
  const activePlayer = g.currentTurnId ? playerMap.get(g.currentTurnId) : null;

  const phaseText =
    phase === 'betting'
      ? `🃏 請下注本輪籌碼（剩 ${room.timeLeft}s 發牌）`
      : phase === 'playing'
      ? `👉 輪到 ${activePlayer ? `${activePlayer.avatar} ${esc(activePlayer.name)}` : ''} 行動（剩 ${room.timeLeft}s）`
      : phase === 'dealer_turn'
      ? '🎩 甜點主廚莊家翻牌補牌中...'
      : '✨ 本輪 21 點結算！';

  const dealerHtml = (g.dealerCards || []).map(renderCardHtml).join('');

  let controlsHtml = '';
  if (phase === 'betting' && myPlayer && myHand) {
    controlsHtml = `
      <div class="bet-toolbar">
        <span>我的下注：<strong>${myHand.bet}</strong></span>
        ${[10, 25, 50, 100].map((a) => `<button class="btn btn-soft btn-sm" data-bj-bet="${a}">${a}</button>`).join('')}
        <button class="btn btn-mint btn-sm" id="bj-ready-btn">${myHand.locked ? '✅ 已鎖定' : '🃏 發牌準備'}</button>
      </div>`;
  } else if (phase === 'playing' && g.currentTurnId === meId && myHand && myHand.status === 'playing') {
    const canDouble = myHand.cards.length === 2 && myPlayer && myPlayer.chips >= myHand.bet;
    controlsHtml = `
      <div class="bet-toolbar">
        <button class="btn btn-primary" id="bj-hit">➕ 要牌 (Hit)</button>
        <button class="btn btn-sunny" id="bj-stand">✋ 停牌 (Stand)</button>
        <button class="btn btn-mint" id="bj-double" ${canDouble ? '' : 'disabled'}>⚡ 加倍 (Double)</button>
      </div>`;
  }

  const statusLabel = {
    betting: '下注中',
    playing: '思考中',
    stood: '已停牌',
    busted: '💥 爆牌！',
    blackjack: '🌟 天牌 21！',
    win: '🎉 獲勝！',
    lose: '😢 惜敗',
    push: '🤝 平手退回',
    skipped: '旁觀本輪',
  };

  const handsHtml = g.hands
    .map((h) => {
      const p = playerMap.get(h.playerId);
      if (!p) return '';
      const isTurn = phase === 'playing' && g.currentTurnId === h.playerId;
      const cls = h.status === 'win' || h.status === 'blackjack' ? 'win' : h.status === 'lose' || h.status === 'busted' ? 'lose' : '';
      return `
        <div class="status-chip-card ${cls}" style="${isTurn ? 'border-color:#e0ad1b;box-shadow:0 0 0 3px rgba(255,209,71,.45);' : ''}">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>${p.avatar} ${esc(p.name)}</strong>
            <span style="font-size:12px;font-weight:800;">點數：${h.value || 0}</span>
          </div>
          <div style="margin:6px 0;min-height:86px;">${(h.cards || []).map(renderCardHtml).join('')}</div>
          <div style="font-size:12px;font-weight:800;">
            下注 ${h.bet} ｜ ${statusLabel[h.status] || h.status} ${h.payout > 0 ? `(+${h.payout})` : ''}
          </div>
        </div>`;
    })
    .join('');

  container.innerHTML = `
    <div class="game-header-bar">
      <div class="phase-banner">${phaseText}</div>
    </div>
    <div style="background:#fffaf3;border:3px solid var(--border);border-radius:18px;padding:14px;text-align:center;">
      <div style="font-weight:900;margin-bottom:6px;">🎩 主廚莊家（點數：${g.dealerValue || 0}）</div>
      <div>${dealerHtml || '<span style="color:#8b7364;font-size:13px;">等待發牌...</span>'}</div>
    </div>
    ${controlsHtml}
    <div class="player-status-grid" style="grid-template-columns:repeat(auto-fill,minmax(210px,1fr));">${handsHtml}</div>
  `;

  container.querySelectorAll('[data-bj-bet]').forEach((btn) => {
    btn.onclick = () => {
      window.PartySound.pop();
      sendAction({ op: 'bet', amount: Number(btn.dataset.bjBet) });
    };
  });
  const readyBtn = container.querySelector('#bj-ready-btn');
  if (readyBtn) readyBtn.onclick = () => { window.PartySound.pop(); sendAction({ op: 'ready' }); };
  const hitBtn = container.querySelector('#bj-hit');
  if (hitBtn) hitBtn.onclick = () => { window.PartySound.card(); sendAction({ op: 'hit' }); };
  const standBtn = container.querySelector('#bj-stand');
  if (standBtn) standBtn.onclick = () => { window.PartySound.pop(); sendAction({ op: 'stand' }); };
  const dblBtn = container.querySelector('#bj-double');
  if (dblBtn) dblBtn.onclick = () => { window.PartySound.coin(); sendAction({ op: 'double' }); };
};
