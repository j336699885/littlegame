'use strict';

const GAME_CATALOG = [
  {
    id: 'crash',
    name: '崩盤',
    subtitle: '氣球飛高高',
    emoji: '🎈',
    color: '#FF7B7B',
    bg: '#FFF0F0',
    tagline: '倍率一路飆升！要在氣球破掉前搶先跳傘收手！',
    rules: '每輪下注後氣球起飛，倍率從 1.00x 不斷上升。隨時點擊「見好就收」鎖定獎金；若來不及收手氣球就破掉，本輪下注歸零！',
    defaultRounds: 5,
  },
  {
    id: 'horse',
    name: '賽馬',
    subtitle: '萌寵大賽跑',
    emoji: '🐴',
    color: '#FFA94D',
    bg: '#FFF4E6',
    tagline: '4 隻超萌跑手同場衝刺，跑道還會出現加速胡蘿蔔！',
    rules: '每輪選擇看好的萌寵跑手下注。比賽途中會隨機觸發加速或滑倒事件，最先衝過終點線的跑手依賠率發放獎金！',
    defaultRounds: 5,
  },
  {
    id: 'blackjack',
    name: '21點',
    subtitle: '甜點主廚牌桌',
    emoji: '🃏',
    color: '#74C0FC',
    bg: '#E7F5FF',
    tagline: '最接近 21 點卻不爆牌的人獲勝，考驗膽識與運氣！',
    rules: '每輪下注後發兩張牌。輪到你時可選擇「要牌」、「停牌」或「加倍」。點數贏過莊家獲雙倍獎金，天牌 21 點更高達 2.5 倍！',
    defaultRounds: 5,
  },
  {
    id: 'dice',
    name: '幸運骰',
    subtitle: '彩虹魔法骰',
    emoji: '🎲',
    color: '#B197FC',
    bg: '#F3F0FF',
    tagline: '大小、單雙、對子、幸運數字，隨心佈局三顆魔法骰！',
    rules: '每輪可在賭桌的多個區域自由放置籌碼（大小、單雙、對子、豹子或指定數字 1~6）。倒數結束後擲出 3 顆骰子一次結算！',
    defaultRounds: 5,
  },
  {
    id: 'hilo',
    name: '猜大小',
    subtitle: '魔法撲克接龍',
    emoji: '🔮',
    color: '#63E6BE',
    bg: '#E6FCF5',
    tagline: '下一張牌比現在大還是小？連勝越多倍率疊越高！',
    rules: '每輪翻開起始牌，大家一起猜下一張「比較大」、「比較小」或「一樣大」。猜對可累積獎金繼續挑戰（最多 4 關），或隨時落袋為安！',
    defaultRounds: 5,
  },
  {
    id: 'coin',
    name: '連環硬幣',
    subtitle: '星月連環翻',
    emoji: '🪙',
    color: '#FFD43B',
    bg: '#FFF9DB',
    tagline: '太陽還是月亮？每翻對一次獎金直接翻倍 2x→4x→8x！',
    rules: '每輪選擇太陽或月亮翻硬幣，猜中即享倍率翻倍！贏過一關後可選擇「見好就收」或「繼續翻倍」（最多連翻 5 次，最高 32 倍）！',
    defaultRounds: 5,
  },
  {
    id: 'blindbox',
    name: '盲盒對決',
    subtitle: '驚喜扭蛋PK',
    emoji: '🎁',
    color: '#F783AC',
    bg: '#FFF0F6',
    tagline: '搶先挑選台面上的神祕盲盒，開出最高價值獨吞獎池！',
    rules: '每輪大家投入同額報名費組成獎池，輪流或搶先挑選架上 9 個盲盒之一。依序開箱比拼寶物分數，最高分者贏走整輪大獎池！',
    defaultRounds: 5,
  },
  {
    id: 'cannon',
    name: '重砲轟炸',
    subtitle: '糖果大砲躲避戰',
    emoji: '💣',
    color: '#FF922B',
    bg: '#FFF4E6',
    tagline: '選好安全格子躲避大砲轟炸，撐過三波狂轟獎金飆 5 倍！',
    rules: '在 4×4 島嶼格子中選一格躲藏，大砲每波隨機轟炸多格！躲過轟炸可選擇帶走獎金，或留下來挑戰下一波更高倍率！',
    defaultRounds: 5,
  },
  {
    id: 'treasure',
    name: '挖寶記',
    subtitle: '兔兔藏寶圖',
    emoji: '⛏️',
    color: '#69DB7C',
    bg: '#EBFBEE',
    tagline: '同桌共挖一張 5×5 藏寶圖，搶寶箱還要小心別踩到地鼠陷阱！',
    rules: '每輪共有 4 次挖掘機會，大家在同一張藏寶圖上各自挑格開挖！挖到金幣、藍寶石或寶箱可疊加倍率，但挖到地鼠陷阱會失去本輪未帶走的寶藏！',
    defaultRounds: 5,
  },
];

const AVATARS = ['🐻', '🐱', '🐰', '🐶', '🦊', '🐼', '🐨', '🐸', '🦁', '🐧', '🐤', '🦄'];

const BOT_PROFILES = [
  { name: '奶茶熊', avatar: '🐻' },
  { name: '布丁貓', avatar: '🐱' },
  { name: '麻糬兔', avatar: '🐰' },
  { name: '薯餅狗', avatar: '🐶' },
  { name: '草莓狐', avatar: '🦊' },
];

const REACTION_EMOJIS = ['🎉', '😂', '😱', '🔥', '👏', '💸', '🍀', '😈'];

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

function createDeck(numDecks = 1) {
  const deck = [];
  for (let d = 0; d < numDecks; d++) {
    for (const suit of SUITS) {
      for (let i = 0; i < RANKS.length; i++) {
        deck.push({
          suit,
          rank: RANKS[i],
          value: i + 1, // A=1 .. K=13
          bjValue: i === 0 ? 11 : Math.min(10, i + 1),
          isRed: suit === '♥' || suit === '♦',
        });
      }
    }
  }
  return shuffle(deck);
}

module.exports = {
  GAME_CATALOG,
  AVATARS,
  BOT_PROFILES,
  REACTION_EMOJIS,
  randInt,
  shuffle,
  createDeck,
};
