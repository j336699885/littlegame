'use strict';

const CrashGame = require('./crash');
const HorseGame = require('./horse');
const BlackjackGame = require('./blackjack');
const DiceGame = require('./dice');
const HiLoGame = require('./hilo');
const CoinGame = require('./coin');
const BlindBoxGame = require('./blindbox');
const CannonGame = require('./cannon');
const TreasureGame = require('./treasure');

const GAME_ENGINES = {
  crash: CrashGame,
  horse: HorseGame,
  blackjack: BlackjackGame,
  dice: DiceGame,
  hilo: HiLoGame,
  coin: CoinGame,
  blindbox: BlindBoxGame,
  cannon: CannonGame,
  treasure: TreasureGame,
};

module.exports = { GAME_ENGINES };
