'use strict';

window.GameRenderers = window.GameRenderers || {};

window.GameRenderers.horse = function renderHorse(container, ctx) {
  const { room, meId, myPlayer, sendAction, playerMap, esc } = ctx;
  const g = room.game;
  if (!g) return;

  const phase = room.phase;
  const myBet = g.bets.find((b) => b.playerId === meId);
  const selectedRacer = myBet && myBet.racerId !== null ? myBet.racerId : Number(container.dataset.selectedRacer || 0);

  // Fast-path during racing so CSS transitions on .horse-runner glide smoothly
  if (
    phase === 'racing' &&
    container.dataset.game === 'horse' &&
    container.dataset.phase === 'racing' &&
    container.dataset.round === String(room.round)
  ) {
    g.racers.forEach((r) => {
      const runner = container.querySelector(`[data-runner-id="${r.id}"]`);
      const pctEl = container.querySelector(`[data-pct-id="${r.id}"]`);
      if (runner) runner.style.left = `${Math.min(96, Math.max(4, r.progress))}%`;
      if (pctEl) pctEl.textContent = `${Math.round(r.progress)}%`;
    });
    const evBox = container.querySelector('#horse-events-box');
    if (evBox) {
      evBox.innerHTML = (g.events || [])
        .slice(0, 3)
        .map((ev) => `<div style="font-size:13px;padding:3px 0;">${esc(ev)}</div>`)
        .join('');
    }
    return;
  }

  container.dataset.game = 'horse';
  container.dataset.phase = phase;
  container.dataset.round = String(room.round);

  const phaseText =
    phase === 'betting'
      ? `🐴 選擇看好的萌寵跑手下注！（剩 ${room.timeLeft}s 開跑）`
      : phase === 'racing'
      ? '🏁 萌寵全速奔馳中！看看誰最先衝線！'
      : `🏆 本輪冠軍：${g.racers[g.winnerId]?.emoji || ''} ${g.racers[g.winnerId]?.name || ''}！`;

  const trackHtml = g.racers
    .map((r) => {
      const pct = Math.min(96, Math.max(4, r.progress));
      const isWinner = phase === 'round_result' && g.winnerId === r.id;
      return `
        <div class="horse-lane">
          <div>
            <strong>${r.emoji} ${esc(r.name)}</strong>
            <div style="font-size:12px;color:#8b7364;">賠率 ${r.odds}x</div>
          </div>
          <div class="horse-bar">
            <div class="horse-runner ${phase === 'racing' ? 'galloping' : ''}" data-runner-id="${r.id}" style="left:${pct}%;">${r.emoji}</div>
          </div>
          <div style="text-align:right;font-weight:900;" data-pct-id="${r.id}">
            ${isWinner ? '👑 冠軍' : `${Math.round(r.progress)}%`}
          </div>
        </div>`;
    })
    .join('');

  const eventsHtml = (g.events || [])
    .slice(0, 3)
    .map((ev) => `<div style="font-size:13px;padding:3px 0;">${esc(ev)}</div>`)
    .join('');

  let controlsHtml = '';
  if (phase === 'betting' && myPlayer && myBet) {
    const racerBtns = g.racers
      .map(
        (r) =>
          `<button class="chip-btn ${selectedRacer === r.id ? 'active' : ''}" data-pick-racer="${r.id}">${r.emoji} ${esc(r.name)} (${r.odds}x)</button>`
      )
      .join('');
    controlsHtml = `
      <div class="bet-toolbar" style="flex-direction:column;gap:10px;">
        <div class="pill-group">${racerBtns}</div>
        <div class="pill-group">
          <span>下注：<strong>${myBet.bet}</strong></span>
          ${[10, 25, 50, 100].map((a) => `<button class="btn btn-soft btn-sm" data-horse-bet="${a}">${a}</button>`).join('')}
          <button class="btn btn-mint btn-sm" id="horse-ready-btn">${myBet.locked ? '✅ 已鎖定' : '🏁 鎖定準備'}</button>
        </div>
      </div>`;
  }

  const betsHtml = g.bets
    .map((b) => {
      const p = playerMap.get(b.playerId);
      if (!p) return '';
      const r = b.racerId !== null ? g.racers[b.racerId] : null;
      const win = phase === 'round_result' && b.payout > 0;
      const lose = phase === 'round_result' && b.bet > 0 && b.payout === 0;
      return `
        <div class="status-chip-card ${win ? 'win' : lose ? 'lose' : ''}">
          <div><strong>${p.avatar} ${esc(p.name)}</strong></div>
          <div style="margin-top:4px;">
            ${r ? `${r.emoji} 押 ${b.bet}` : '尚未選馬'}
            ${win ? ` → 🎉 +${b.payout}` : ''}
          </div>
        </div>`;
    })
    .join('');

  container.innerHTML = `
    <div class="game-header-bar">
      <div class="phase-banner">${phaseText}</div>
    </div>
    <div class="horse-track">${trackHtml}</div>
    <div id="horse-events-box" style="margin-top:10px;background:#fffaf3;border:2px solid var(--border);border-radius:12px;padding:8px 12px;${eventsHtml ? '' : 'display:none;'}">${eventsHtml}</div>
    ${controlsHtml}
    <div class="player-status-grid">${betsHtml}</div>
  `;

  container.querySelectorAll('[data-pick-racer]').forEach((btn) => {
    btn.onclick = () => {
      window.PartySound.pop();
      const rid = Number(btn.dataset.pickRacer);
      container.dataset.selectedRacer = String(rid);
      const curBet = myBet && myBet.bet > 0 ? myBet.bet : Math.min(25, myPlayer.chips);
      sendAction({ op: 'bet', racerId: rid, amount: curBet });
    };
  });

  container.querySelectorAll('[data-horse-bet]').forEach((btn) => {
    btn.onclick = () => {
      window.PartySound.pop();
      const rid = Number(container.dataset.selectedRacer || 0);
      sendAction({ op: 'bet', racerId: rid, amount: Number(btn.dataset.horseBet) });
    };
  });

  const readyBtn = container.querySelector('#horse-ready-btn');
  if (readyBtn) {
    readyBtn.onclick = () => {
      window.PartySound.pop();
      sendAction({ op: 'ready' });
    };
  }
};
