'use strict';

window.GameRenderers = window.GameRenderers || {};

const DICE_FACES = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

window.GameRenderers.dice = function renderDice(container, ctx) {
  const { room, meId, myPlayer, sendAction, playerMap, esc } = ctx;
  const g = room.game;
  if (!g) return;

  const phase = room.phase;
  const myEntry = g.bets.find((b) => b.playerId === meId);
  const chipAmt = Number(container.dataset.chipAmt || 20);

  const phaseText =
    phase === 'betting'
      ? `🎲 點選下方區域自由押注！（剩 ${room.timeLeft}s 擲骰）`
      : phase === 'rolling'
      ? '✨ 魔法骰盅用力搖晃中...'
      : `🎯 開出點數：${g.dice.join(' + ')} = ${g.sum} 點！`;

  const diceHtml = (g.dice || [1, 2, 3])
    .map((d) => `<div class="die-face ${phase === 'rolling' ? 'rolling' : ''}">${phase === 'rolling' ? '🎲' : DICE_FACES[d] || d}</div>`)
    .join('');

  const zonesHtml = (g.zones || [])
    .map((z) => {
      const myAmt = myEntry?.zones?.[z.id] || 0;
      const isWin = phase === 'round_result' && (g.winningZones || []).includes(z.id);
      return `
        <button class="dice-zone-btn ${myAmt > 0 ? 'has-bet' : ''} ${isWin ? 'winner' : ''}" data-zone="${z.id}" ${phase !== 'betting' ? 'disabled' : ''}>
          <div style="font-weight:900;font-size:14px;">${esc(z.label)}</div>
          <div style="font-size:12px;color:#8b7364;">${z.multLabel}</div>
          ${myAmt > 0 ? `<div style="margin-top:4px;font-weight:900;color:#d9480f;">🪙 ${myAmt}</div>` : ''}
        </button>`;
    })
    .join('');

  let toolbarHtml = '';
  if (phase === 'betting' && myPlayer && myEntry) {
    toolbarHtml = `
      <div class="bet-toolbar">
        <span>單次籌碼：</span>
        ${[10, 20, 50].map((c) => `<button class="chip-btn ${chipAmt === c ? 'active' : ''}" data-chip="${c}">${c}</button>`).join('')}
        <button class="btn btn-soft btn-sm" id="dice-clear">🧹 清空重押</button>
        <button class="btn btn-mint btn-sm" id="dice-ready">${myEntry.locked ? '✅ 已鎖定' : '🎲 鎖定準備'}</button>
      </div>`;
  }

  const playersHtml = g.bets
    .map((b) => {
      const p = playerMap.get(b.playerId);
      if (!p) return '';
      const win = phase === 'round_result' && b.payout > 0;
      const lose = phase === 'round_result' && b.totalBet > 0 && b.payout === 0;
      return `
        <div class="status-chip-card ${win ? 'win' : lose ? 'lose' : ''}">
          <div><strong>${p.avatar} ${esc(p.name)}</strong></div>
          <div style="margin-top:4px;">總押 ${b.totalBet} ${phase === 'round_result' ? (b.payout > 0 ? `→ 🎉 +${b.payout}` : '→ 未中') : ''}</div>
        </div>`;
    })
    .join('');

  container.innerHTML = `
    <div class="game-header-bar">
      <div class="phase-banner">${phaseText}</div>
    </div>
    <div class="dice-cup">${diceHtml}</div>
    <div class="dice-board">${zonesHtml}</div>
    ${toolbarHtml}
    <div class="player-status-grid">${playersHtml}</div>
  `;

  container.querySelectorAll('[data-chip]').forEach((btn) => {
    btn.onclick = () => {
      window.PartySound.pop();
      container.dataset.chipAmt = btn.dataset.chip;
      renderDice(container, ctx);
    };
  });
  container.querySelectorAll('[data-zone]').forEach((btn) => {
    btn.onclick = () => {
      window.PartySound.pop();
      sendAction({ op: 'add_bet', zoneId: btn.dataset.zone, amount: chipAmt });
    };
  });
  const clearBtn = container.querySelector('#dice-clear');
  if (clearBtn) clearBtn.onclick = () => { window.PartySound.pop(); sendAction({ op: 'clear' }); };
  const readyBtn = container.querySelector('#dice-ready');
  if (readyBtn) readyBtn.onclick = () => { window.PartySound.pop(); sendAction({ op: 'ready' }); };
};
