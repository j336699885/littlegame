'use strict';

window.GameRenderers = window.GameRenderers || {};

window.GameRenderers.hilo = function renderHiLo(container, ctx) {
  const { room, meId, myPlayer, sendAction, playerMap, esc } = ctx;
  const g = room.game;
  if (!g) return;

  const phase = room.phase;
  const myEntry = g.entries.find((e) => e.playerId === meId);
  const curr = g.currentCard;

  const phaseText =
    phase === 'betting'
      ? `🔮 起始牌已翻開！請下注（剩 ${room.timeLeft}s 開始接龍）`
      : phase === 'choosing'
      ? `第 ${g.step}/${g.maxSteps} 關：猜下一張比 ${curr?.rank || ''}${curr?.suit || ''} 大還是小？（${room.timeLeft}s）`
      : phase === 'revealing'
      ? `✨ ${esc(g.lastResultText || '翻牌中...')}`
      : '🏁 本輪接龍結算！';

  const cardTrail = (g.cards || [])
    .map((c, idx) => {
      const isLast = idx === g.cards.length - 1;
      return `<div class="playing-card ${isLast ? 'big' : ''} ${c.isRed ? 'red' : ''}"><div>${c.rank}</div><div>${c.suit}</div></div>`;
    })
    .join('');

  let controlsHtml = '';
  if (myPlayer && myEntry) {
    if (phase === 'betting') {
      controlsHtml = `
        <div class="bet-toolbar">
          <span>我的下注：<strong>${myEntry.bet}</strong></span>
          ${[10, 25, 50, 100].map((a) => `<button class="btn btn-soft btn-sm" data-hl-bet="${a}">${a}</button>`).join('')}
          <button class="btn btn-mint btn-sm" id="hl-ready">${myEntry.locked ? '✅ 已鎖定' : '🔮 鎖定開始'}</button>
        </div>`;
    } else if (phase === 'choosing' && myEntry.status === 'active') {
      const odds = g.odds || {};
      controlsHtml = `
        <div class="bet-toolbar">
          <button class="btn btn-primary" data-hl-choice="higher" ${odds.higher ? '' : 'disabled'}>
            ⬆️ 比較大 (${odds.higher || '-'}x)
          </button>
          <button class="btn btn-sky" data-hl-choice="lower" ${odds.lower ? '' : 'disabled'}>
            ⬇️ 比較小 (${odds.lower || '-'}x)
          </button>
          <button class="btn btn-sunny" data-hl-choice="same">
            ⚖️ 一樣大 (${odds.same}x)
          </button>
          ${myEntry.streak >= 1 ? `<button class="btn btn-mint" data-hl-choice="cashout">💰 收手 (${myEntry.pot})</button>` : ''}
        </div>`;
    }
  }

  const playersHtml = g.entries
    .map((e) => {
      const p = playerMap.get(e.playerId);
      if (!p) return '';
      const cls = e.status === 'cashed' ? 'win' : e.status === 'lost' ? 'lose' : '';
      let txt = `下注 ${e.bet}`;
      if (e.status === 'active') txt = `🔥 累積 ${e.pot} (${e.streak}連勝) ${e.choice ? '✅已選' : '思考中'}`;
      else if (e.status === 'cashed') txt = `💰 帶走 +${e.pot}`;
      else if (e.status === 'lost') txt = `💨 猜錯了`;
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
    <div style="display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;padding:16px;background:#fffaf3;border:3px solid var(--border);border-radius:18px;">
      ${cardTrail}
    </div>
    ${controlsHtml}
    <div class="player-status-grid">${playersHtml}</div>
  `;

  container.querySelectorAll('[data-hl-bet]').forEach((btn) => {
    btn.onclick = () => { window.PartySound.pop(); sendAction({ op: 'bet', amount: Number(btn.dataset.hlBet) }); };
  });
  const readyBtn = container.querySelector('#hl-ready');
  if (readyBtn) readyBtn.onclick = () => { window.PartySound.pop(); sendAction({ op: 'ready' }); };
  container.querySelectorAll('[data-hl-choice]').forEach((btn) => {
    btn.onclick = () => {
      window.PartySound.card();
      sendAction({ op: 'choose', choice: btn.dataset.hlChoice });
    };
  });
};
