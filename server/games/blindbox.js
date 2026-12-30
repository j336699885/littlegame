'use strict';

const BaseGame = require('./base');
const { shuffle } = require('./common');

const BOX_POOL = [
  { name: '惡作劇炸彈', emoji: '💣', points: -30, rarity: 'prank' },
  { name: '可愛衛生紙', emoji: '🧻', points: 15, rarity: 'common' },
  { name: '草莓糖果', emoji: '🍬', points: 40, rarity: 'common' },
  { name: '焦糖甜甜圈', emoji: '🍩', points: 75, rarity: 'uncommon' },
  { name: '限定泰迪熊', emoji: '🧸', points: 120, rarity: 'rare' },
  { name: '奶油小蛋糕', emoji: '🍰', points: 150, rarity: 'rare' },
  { name: '黃金皇冠', emoji: '👑', points: 220, rarity: 'epic' },
  { name: '隱藏版星鑽', emoji: '💎', points: 360, rarity: 'legend' },
  { name: '幸運四葉草', emoji: '🍀', points: 95, rarity: 'uncommon' },
];

const BOX_COLORS = ['#FFADAD', '#FFD6A5', '#FDFFB6', '#CAFFBF', '#9BF6FF', '#A0C4FF', '#BDB2FF', '#FFC6FF', '#FDE2E4'];

class BlindBoxGame extends BaseGame {
  constructor(room) {
    super(room);
    this.entryFee = 40;
    this.roundPot = 0;
    this.boxes = [];
    this.picks = new Map(); // playerId -> { boxId, revealed, points, payout }
    this.revealQueue = [];
    this.revealIdx = 0;
    this.winnerIds = [];
  }

  onStartRound() {
    this.ensurePlayersHaveChips(this.entryFee);
    this.phase = 'picking';
    this.roundPot = 0;
    this.picks.clear();
    this.winnerIds = [];
    this.revealQueue = [];
    this.revealIdx = 0;

    const shuffledItems = shuffle(BOX_POOL);
    this.boxes = shuffledItems.map((item, idx) => ({
      id: idx,
      color: BOX_COLORS[idx],
      pickedBy: null,
      revealed: false,
      item,
    }));

    for (const p of this.room.players) {
      p.chips -= this.entryFee;
      this.roundPot += this.entryFee;
      this.picks.set(p.id, {
        playerId: p.id,
        boxId: null,
        revealed: false,
        points: null,
        payout: 0,
      });
    }

    // Bots pick after a short natural delay
    this.schedule(() => {
      for (const p of this.room.players) {
        if (!p.isBot) continue;
        this._assignRandomBox(p.id);
      }
      this.checkAllPicked();
      this.broadcast();
    }, 1500);

    this.startCountdown(10, () => this.startRevealing());
  }

  _assignRandomBox(playerId) {
    const pick = this.picks.get(playerId);
    if (!pick || pick.boxId !== null) return;
    const avail = this.boxes.filter((b) => b.pickedBy === null);
    if (avail.length === 0) return;
    const chosen = avail[Math.floor(Math.random() * avail.length)];
    chosen.pickedBy = playerId;
    pick.boxId = chosen.id;
  }

  handleAction(player, action) {
    if (this.phase !== 'picking') return;
    if (action.op !== 'pick') return;
    const boxId = Number(action.boxId);
    const box = this.boxes[boxId];
    const pick = this.picks.get(player.id);
    if (!box || !pick || box.pickedBy !== null) return;

    // Allow changing pick before reveal
    if (pick.boxId !== null && this.boxes[pick.boxId]) {
      this.boxes[pick.boxId].pickedBy = null;
    }
    box.pickedBy = player.id;
    pick.boxId = box.id;
    this.checkAllPicked();
    this.broadcast();
  }

  checkAllPicked() {
    const allPicked = this.room.players.every((p) => this.picks.get(p.id)?.boxId !== null);
    if (allPicked && this.timeLeft > 1) {
      this.timeLeft = 1;
    }
  }

  startRevealing() {
    this.clearTimers();
    for (const p of this.room.players) {
      this._assignRandomBox(p.id);
    }

    this.phase = 'revealing';
    this.revealQueue = this.room.players.map((p) => p.id);
    this.revealIdx = 0;
    this.broadcast();

    this.schedule(() => this.revealNext(), 700);
  }

  revealNext() {
    if (this.revealIdx >= this.revealQueue.length) {
      this.settleRound();
      return;
    }

    const pid = this.revealQueue[this.revealIdx];
    const pick = this.picks.get(pid);
    if (pick && pick.boxId !== null) {
      const box = this.boxes[pick.boxId];
      box.revealed = true;
      pick.revealed = true;
      pick.points = box.item.points;
    }
    this.revealIdx += 1;
    this.broadcast();
    this.schedule(() => this.revealNext(), 1100);
  }

  settleRound() {
    this.phase = 'round_result';
    // Reveal any unpicked boxes just so players see what they missed!
    for (const box of this.boxes) {
      box.revealed = true;
    }

    let maxPts = -Infinity;
    for (const pick of this.picks.values()) {
      if (pick.points !== null && pick.points > maxPts) {
        maxPts = pick.points;
      }
    }

    const winners = [];
    for (const pick of this.picks.values()) {
      if (pick.points === maxPts) winners.push(pick.playerId);
    }
    this.winnerIds = winners;

    const share = winners.length > 0 ? Math.floor(this.roundPot / winners.length) : 0;
    for (const p of this.room.players) {
      const pick = this.picks.get(p.id);
      if (!pick) continue;
      let bonus = 0;
      if (pick.boxId !== null && this.boxes[pick.boxId]?.item?.rarity === 'legend') {
        bonus = 40;
      }
      if (winners.includes(p.id)) {
        pick.payout = share + bonus;
        p.chips += pick.payout;
      } else if (bonus > 0) {
        pick.payout = bonus;
        p.chips += bonus;
      }
    }

    this.broadcast();
    this.schedule(() => this.nextRound(), 4200);
  }

  getGameState() {
    return {
      entryFee: this.entryFee,
      roundPot: this.roundPot,
      winnerIds: this.winnerIds,
      boxes: this.boxes.map((b) => ({
        id: b.id,
        color: b.color,
        pickedBy: b.pickedBy,
        revealed: b.revealed,
        item: b.revealed ? b.item : null,
      })),
      picks: Array.from(this.picks.values()),
    };
  }
}

module.exports = BlindBoxGame;
