'use strict';

window.GameRenderers = window.GameRenderers || {};

window.GameRenderers.blindbox = function renderBlindBox(container, ctx) {
  const { room, meId, myPlayer, sendAction, playerMap, esc } = ctx;
  const g = room.game;
  if (!g) return;

  const phase = room.phase;
  const phaseText =
    phase === 'picking'
      ? `🎁 每人投入 ${g.entryFee} 籌碼（總獎池 ${g.roundPot}），快搶選一個盲盒！（${room.timeLeft}s）`
      : phase === 'revealing'
      ? '✨ 緊張開箱中！誰會開出最高分大獎？'
      : `🏆 本輪大贏家獨得獎池 ${g.roundPot}！`;

  const boxesHtml = (g.boxes || [])
    .map((b) => {
      const picker = b.pickedBy ? playerMap.get(b.pickedBy) : null;
      const isMine = b.pickedBy === meId;
      const canClick = phase === 'picking' && myPlayer && !b.pickedBy;

      if (b.revealed && b.item) {
        return `
          <div class="mystery-box revealed-pop disabled" style="background:#fffdf9;border-color:${picker ? '#ff922b' : '#dee2e6'};">
            <div style="font-size:34px;">${b.item.emoji}</div>
            <div style="font-weight:900;font-size:14px;margin-top:4px;">${esc(b.item.name)}</div>
            <div style="font-weight:900;color:${b.item.points >= 0 ? '#2b8a3e' : '#e03131'};font-size:14px;">${b.item.points} 分</div>
            ${picker ? `<div style="margin-top:4px;font-size:12px;">${picker.avatar} ${esc(picker.name)}</div>` : '<div style="font-size:11px;color:#adb5bd;">無人挑選</div>'}
          </div>`;
      }

      return `
        <button class="mystery-box ${isMine ? 'picked' : ''} ${canClick ? '' : 'disabled'}"
          style="background:${b.color};"
          data-box-id="${b.id}" ${canClick ? '' : 'disabled'}>
          <div style="font-size:36px;">🎁</div>
          <div style="font-weight:900;font-size:13px;margin-top:4px;">盲盒 #${b.id + 1}</div>
          <div style="font-size:12px;margin-top:4px;font-weight:800;">
            ${picker ? `${picker.avatar} ${esc(picker.name)}` : '點擊搶選'}
          </div>
        </button>`;
    })
    .join('');

  const picksHtml = (g.picks || [])
    .map((pk) => {
      const p = playerMap.get(pk.playerId);
      if (!p) return '';
      const isWin = phase === 'round_result' && (g.winnerIds || []).includes(pk.playerId);
      const cls = isWin ? 'win' : phase === 'round_result' ? 'lose' : '';
      return `
        <div class="status-chip-card ${cls}">
          <div><strong>${p.avatar} ${esc(p.name)}</strong></div>
          <div style="margin-top:4px;">
            ${pk.revealed ? `分數：${pk.points} 分` : pk.boxId !== null ? `已選 #${pk.boxId + 1}` : '挑選中...'}
            ${pk.payout > 0 ? ` → 🎉 +${pk.payout}` : ''}
          </div>
        </div>`;
    })
    .join('');

  container.innerHTML = `
    <div class="game-header-bar">
      <div class="phase-banner">${phaseText}</div>
      <div class="round-pill">獎池 💰 ${g.roundPot}</div>
    </div>
    <div class="box-shelf">${boxesHtml}</div>
    <div class="player-status-grid">${picksHtml}</div>
  `;

  container.querySelectorAll('[data-box-id]').forEach((btn) => {
    btn.onclick = () => {
      window.PartySound.pop();
      sendAction({ op: 'pick', boxId: Number(btn.dataset.boxId) });
    };
  });
};
