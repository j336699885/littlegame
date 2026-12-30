'use strict';

window.GameRenderers = window.GameRenderers || {};

window.GameRenderers.coin = function renderCoin(container, ctx) {
  const { room, meId, myPlayer, sendAction, playerMap, esc } = ctx;
  const g = room.game;
  if (!g) return;

  const phase = room.phase;
  const myEntry = g.entries.find((e) => e.playerId === meId);

  const flipLabel = g.lastFlip === 'sun' ? '☀️ 太陽' : g.lastFlip === 'moon' ? '🌙 月亮' : '🪙 準備翻幣';
  const phaseText =
    phase === 'betting'
      ? `🪙 下注開始連環翻！（剩 ${room.timeLeft}s）`
      : phase === 'choosing'
      ? `第 ${g.step}/${g.maxSteps} 翻：選太陽或月亮！（剩 ${room.timeLeft}s）`
      : phase === 'flipping'
      ? `✨ 結果揭曉：${flipLabel}！`
      : '🏁 本輪連環硬幣結算！';

  const coinFace = phase === 'choosing' && g.step === 1 ? '🪙' : g.lastFlip === 'sun' ? '☀️' : g.lastFlip === 'moon' ? '🌙' : '🪙';

  let controlsHtml = '';
  if (myPlayer && myEntry) {
    if (phase === 'betting') {
      controlsHtml = `
        <div class="bet-toolbar">
          <span>我的下注：<strong>${myEntry.bet}</strong></span>
          ${[10, 25, 50, 100].map((a) => `<button class="btn btn-soft btn-sm" data-cn-bet="${a}">${a}</button>`).join('')}
          <button class="btn btn-mint btn-sm" id="cn-ready">${myEntry.locked ? '✅ 已鎖定' : '🪙 鎖定準備'}</button>
        </div>`;
    } else if (phase === 'choosing' && myEntry.status === 'active') {
      controlsHtml = `
        <div class="bet-toolbar">
          <button class="btn btn-sunny ${myEntry.choice === 'sun' ? '' : ''}" data-cn-choice="sun">
            ☀️ 太陽 ${myEntry.choice === 'sun' ? '✓' : ''}
          </button>
          <button class="btn btn-sky" data-cn-choice="moon">
            🌙 月亮 ${myEntry.choice === 'moon' ? '✓' : ''}
          </button>
          ${myEntry.streak >= 1 ? `<button class="btn btn-mint" data-cn-choice="cashout">💰 見好就收 (${myEntry.pot})</button>` : ''}
        </div>`;
    }
  }

  const playersHtml = g.entries
    .map((e) => {
      const p = playerMap.get(e.playerId);
      if (!p) return '';
      const cls = e.status === 'cashed' ? 'win' : e.status === 'lost' ? 'lose' : '';
      let txt = `下注 ${e.bet}`;
      if (e.status === 'active') {
        const pick = e.choice === 'sun' ? '☀️' : e.choice === 'moon' ? '🌙' : '思考中';
        txt = `🔥 ${e.pot} (${e.streak}連勝) ｜ ${pick}`;
      } else if (e.status === 'cashed') {
        txt = `💰 收下 +${e.pot}`;
      } else if (e.status === 'lost') {
        txt = `💨 連勝中斷`;
      }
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
    <div class="coin-stage">
      <div class="giant-coin ${phase === 'flipping' ? 'spinning' : ''}">${phase === 'flipping' ? '✨' : coinFace}</div>
      <div style="margin-top:10px;font-weight:800;color:#8b7364;">
        ${g.lastFlip ? `上一次開出：${flipLabel}` : '連翻 5 次最高可達 32x 倍率！'}
      </div>
    </div>
    ${controlsHtml}
    <div class="player-status-grid">${playersHtml}</div>
  `;

  container.querySelectorAll('[data-cn-bet]').forEach((btn) => {
    btn.onclick = () => { window.PartySound.pop(); sendAction({ op: 'bet', amount: Number(btn.dataset.cnBet) }); };
  });
  const readyBtn = container.querySelector('#cn-ready');
  if (readyBtn) readyBtn.onclick = () => { window.PartySound.pop(); sendAction({ op: 'ready' }); };
  container.querySelectorAll('[data-cn-choice]').forEach((btn) => {
    btn.onclick = () => { window.PartySound.coin(); sendAction({ op: 'choose', choice: btn.dataset.cnChoice }); };
  });
};
