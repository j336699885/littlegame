'use strict';

/**
 * Content moderation for in-room chat and player nicknames.
 * Blocks links, advertisements/contact solicitation, pornographic terms, and profanity.
 */

// Normalize text to catch obfuscations (full-width chars, zero-width spaces, spaced letters)
function normalizeForScan(input) {
  const original = String(input || '').replace(/[\u200B-\u200D\uFEFF]/g, '');
  const nfkc = original.normalize('NFKC');
  const lower = nfkc.toLowerCase();
  // Collapsed version without spaces/punctuation to catch "f u c k", "a.v", "加 line"
  const collapsed = lower.replace(/[\s\-_.*·•,|/\\~`'"!！?？:：;；()（）\[\]{}]+/g, '');
  return { raw: original, lower, collapsed };
}

// 1. Links & URLs
const LINK_REGEXES = [
  /https?:\/\//i,
  /ftp:\/\//i,
  /www\.[a-z0-9\-]+/i,
  /[a-z0-9\-]{2,}\.(com|net|org|tw|cn|hk|jp|kr|io|app|cc|me|xyz|vip|club|bet|win|top|site|online|info|biz|tv|co|gg|ly|gl|re|ps|to)\b/i,
  /\b(bit\.ly|tinyurl\.com|t\.co|goo\.gl|reurl\.cc|pse\.is|lihi\.cc|risu\.io|ppt\.cc|supr\.link|discord\.gg|line\.me|t\.me)\b/i,
  /\b\d{1,3}(?:\.\d{1,3}){3}\b/,
];

const COLLAPSED_LINK_HINTS = [
  'http://',
  'https://',
  '點com',
  '點tw',
  'dotcom',
  'lineme',
  'discordgg',
  'reurlcc',
];

// 2. Ads, gambling promos, contact solicitation, phone numbers
const AD_PATTERNS = [
  /加\s*(?:我|我的)?\s*(?:line|賴|微信|wechat|tg|telegram|ig|dc)/i,
  /(?:line|賴|微信|wechat|telegram|tg)\s*(?:id|帳號|號|:|：)/i,
  /私訊\s*(?:領|拿|了解|報名|免費)/i,
  /(?:免費|限時)\s*(?:領取|送|試玩|體驗金)/i,
  /(?:代儲|代練|賣帳號|買帳號|買賣幣|收幣|出幣|幣商|刷單|兼職|日領|高薪|在家賺錢)/i,
  /(?:娛樂城|現金版|球版|信用版|百家樂|出金|首儲|返水|優惠碼|折扣碼|招代理|穩定獲利|穩賺)/i,
  /09\d{2}[\s\-]?\d{3}[\s\-]?\d{3}/,
  /\d{9,}/,
];

// 3. Pornographic / adult / sexual terms
const PORN_TERMS = [
  '色情', '成人片', '成人網', '黃片', 'a片', 'av女優', '約炮', '約砲', '一夜情',
  '援交', '包養', '裸照', '裸聊', '露點', '自慰', '打手槍', '口交', '性交',
  '做愛', '打砲', '打炮', '陰莖', '陰道', '肉棒', '精液', '高潮', 'sm調教',
  'porn', 'pornhub', 'xvideos', 'xnxx', 'onlyfans', 'hentai', 'nsfw', 'blowjob',
  'handjob', 'masturbat', 'dildo', 'vagina', 'penis', 'cumshot', 'boobs', 'nude', 'xxx',
];

// 4. Profanity / slurs / abusive terms
const PROFANITY_TERMS = [
  '幹你娘', '幹您娘', '操你媽', '肏你媽', '草泥馬', '靠北', '靠腰', '機掰', '雞掰', '雞巴',
  '破麻', '婊子', '賤人', '賤貨', '畜生', '去死', '死全家', '腦殘', '智障', '白痴', '低能兒',
  '傻逼', '傻b', '媽的', '他媽的', '王八蛋', '狗娘養', '三字經', '干你', '幹死', '懶覺', 'LP',
  'fuck', 'fucker', 'fucking', 'shit', 'bitch', 'asshole', 'bastard', 'slut', 'whore',
  'dickhead', 'cock', 'pussy', 'cunt', 'motherfucker', 'nigger', 'faggot', 'retard',
];

function checkContent(input) {
  const { raw, lower, collapsed } = normalizeForScan(input);
  if (!raw.trim()) {
    return { ok: false, category: 'empty', reason: '請輸入訊息內容喔！' };
  }

  for (const rx of LINK_REGEXES) {
    if (rx.test(lower)) {
      return { ok: false, category: 'link', reason: '為保護大家安全，對話框禁止傳送網址或連結！' };
    }
  }
  for (const hint of COLLAPSED_LINK_HINTS) {
    if (collapsed.includes(hint)) {
      return { ok: false, category: 'link', reason: '為保護大家安全，對話框禁止傳送網址或連結！' };
    }
  }

  for (const rx of AD_PATTERNS) {
    if (rx.test(lower) || rx.test(collapsed)) {
      return { ok: false, category: 'ad', reason: '對話框禁止張貼廣告、推銷、聯絡帳號或電話資訊！' };
    }
  }

  for (const term of PORN_TERMS) {
    const t = term.toLowerCase();
    if (lower.includes(t) || collapsed.includes(t)) {
      return { ok: false, category: 'porn', reason: '訊息包含成人或色情相關詞彙，無法送出喔！' };
    }
  }

  for (const term of PROFANITY_TERMS) {
    const t = term.toLowerCase();
    // For short ASCII words, check word boundaries on lower, or direct match on Chinese
    if (/^[a-z]+$/.test(t)) {
      const wordRx = new RegExp(`\\b${t}\\b`, 'i');
      if (wordRx.test(lower) || (t.length >= 4 && collapsed.includes(t))) {
        return { ok: false, category: 'profanity', reason: '請保持友善同樂氣氛，禁止不當或攻擊性言詞喔！' };
      }
    } else if (lower.includes(t) || collapsed.includes(t)) {
      return { ok: false, category: 'profanity', reason: '請保持友善同樂氣氛，禁止不當或攻擊性言詞喔！' };
    }
  }

  return { ok: true, cleanText: raw.trim() };
}

function sanitizeNickname(name) {
  const trimmed = String(name || '').trim().slice(0, 14);
  if (!trimmed) return '小玩家';
  const res = checkContent(trimmed);
  if (!res.ok) return '友善小玩家';
  return res.cleanText;
}

module.exports = { checkContent, sanitizeNickname };
