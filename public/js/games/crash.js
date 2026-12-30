'use strict';

window.GameRenderers = window.GameRenderers || {};

window.GameRenderers.crash = function renderCrash(container, ctx) {
  const { room, meId, myPlayer, sendAction, playerMap, esc } = ctx;
  const g = room.game;
  if (!g) return;

  const myEntry = g.entries.find((e) => e.playerId === meId);
  const phase = room.phase;

  // Fast path update during flying to prevent button jitter
  if (
    phase === 'flying' &&
    container.dataset.game === 'crash' &&
    container.dataset.phase === 'flying' &&
    container.dataset.round === String(room.round)
  ) {
    const multEl = container.querySelector('#crash-mult');
    const balloonEl = container.querySelector('#crash-balloon');
    if (multEl) multEl.textContent = `${g.multiplier.toFixed(2)}x`;
    if (balloonEl) {
      const scale = Math.min(1.65, 1 + (g.multiplier - 1) * 0.14);
      const lift = Math.min(45, (g.multiplier - 1) * 14);
      balloonEl.style.transform = `translateY(${-lift}px) scale(${scale})`;
    }
    const cashBtn = container.querySelector('#crash-cashout-btn');
    if (cashBtn && myEntry) {
      if (myEntry.status === 'flying') {
        const est = Math.floor(myEntry.bet * g.multiplier);
        cashBtn.disabled = false;
        cashBtn.textContent = `🪂 見好就收！(+${est} 籌碼)`;
      } else {
        cashBtn.disabled = true;
        cashBtn.textContent = myEntry.status === 'cashed' ? `✅ 已跳傘 (${myEntry.cashoutMult}x)` : '👀 本輪觀望中';
      }
    }
    const gridEl = container.querySelector('#crash-entries');
    if (gridEl) gridEl.innerHTML = renderEntries(g.entries, playerMap, esc);
    return;
  }

  container.dataset.game = 'crash';
  container.dataset.phase = phase;
  container.dataset.round = String(room.round);

  const historyHtml = (g.history || [])
    .map((h) => `<span class="chip-btn" style="padding:3px 9px;font-size:12px;">${h.toFixed(2)}x</span>`)
    .join(' ');

  const phaseText =
    phase === 'betting'
      ? `🎈 請下注！氣球即將在 ${room.timeLeft}s 後起飛`
      : phase === 'flying'
      ? '🚀 氣球越飛越高囉！隨時按下「見好就收」跳傘！'
      : `💥 氣球在 ${g.crashedAt ? g.crashedAt.toFixed(2) : g.multiplier.toFixed(2)}x 破掉啦！`;

  let controlsHtml = '';
  if (myPlayer && myEntry) {
    if (phase === 'betting') {
      const amounts = [10, 25, 50, 100];
      controlsHtml = `
        <div class="bet-toolbar">
          <span>我的下注：<strong>${myEntry.bet}</strong></span>
          ${amounts
            .map(
              (a) =>
                `<button class="btn btn-soft btn-sm" data-bet="${a}">${a}</button>`
            )
            .join('')}
          <button class="btn btn-soft btn-sm" data-bet="${myPlayer.chips + myEntry.bet}">ALL IN</button>
          <button class="btn btn-mint btn-sm" id="crash-ready-btn">${myEntry.locked ? '✅ 已鎖定' : '🚀 鎖定準備'}</button>
        </div>`;
    } else if (phase === 'flying') {
      const canCash = myEntry.status === 'flying';
      const est = Math.floor(myEntry.bet * g.multiplier);
      controlsHtml = `
        <div class="bet-toolbar">
          <button class="btn btn-sunny btn-lg" id="crash-cashout-btn" ${canCash ? '' : 'disabled'}>
            ${canCash ? `🪂 見好就收！(+${est} 籌碼)` : myEntry.status === 'cashed' ? `✅ 已跳傘 (${myEntry.cashoutMult}x)` : '👀 本輪觀望中'}
          </button>
        </div>`;
    }
  }

  container.innerHTML = `
    <div class="game-header-bar">
      <div class="phase-banner">${phaseText}</div>
      <div>近期紀錄：${historyHtml || '<span style="color:#8b7364;font-size:12px;">尚無紀錄</span>'}</div>
    </div>
    <div class="crash-arena">
      <div class="crash-cloud" style="top:24px;animation-delay:0s;">☁️</div>
      <div class="crash-cloud" style="top:76px;animation-delay:3.2s;font-size:26px;">☁️</div>
      <div id="crash-balloon" class="crash-balloon ${phase === 'flying' ? 'wobble' : ''}">${phase === 'round_result' ? '💥' : '🎈'}</div>
      <div id="crash-mult" class="crash-mult">${g.multiplier.toFixed(2)}x</div>
    </div>
    ${controlsHtml}
    <div id="crash-entries" class="player-status-grid">${renderEntries(g.entries, playerMap, esc)}</div>
  `;

  container.querySelectorAll('[data-bet]').forEach((btn) => {
    btn.onclick = () => {
      window.PartySound.pop();
      sendAction({ op: 'bet', amount: Number(btn.dataset.bet) });
    };
  });
  const readyBtn = container.querySelector('#crash-ready-btn');
  if (readyBtn) {
    readyBtn.onclick = () => {
      window.PartySound.pop();
      sendAction({ op: 'ready' });
    };
  }
  const cashBtn = container.querySelector('#crash-cashout-btn');
  if (cashBtn) {
    cashBtn.onclick = () => {
      window.PartySound.coin();
      if (window.spawnConfetti) window.spawnConfetti(12);
      sendAction({ op: 'cashout' });
    };
  }
};

function renderEntries(entries, playerMap, esc) {
  return entries
    .map((e) => {
      const p = playerMap.get(e.playerId);
      if (!p) return '';
      let cls = '';
      let statusTxt = `下注 ${e.bet}`;
      if (e.status === 'cashed') {
        cls = 'win';
        statusTxt = `🪂 ${e.cashoutMult}x 帶走 +${e.payout}`;
      } else if (e.status === 'crashed') {
        cls = 'lose';
        statusTxt = `💥 沒躲過 (-${e.bet})`;
      } else if (e.status === 'skipped' || e.status === 'waiting') {
        statusTxt = e.bet > 0 ? `準備中 (${e.bet})` : '尚未下注';
      } else if (e.status === 'ready') {
        statusTxt = `✅ 下注 ${e.bet}`;
      } else if (e.status === 'flying') {
        statusTxt = `🎈 飛行中 (${e.bet})`;
      }
      return `
        <div class="status-chip-card ${cls}">
          <div><strong>${p.avatar} ${esc(p.name)}</strong></div>
          <div style="margin-top:4px;">${statusTxt}</div>
        </div>`;
    })
    .join('');
}
