# 🎪 歡樂派對桌遊屋（9 款多人同樂小遊戲）

靈感來自《Dub Night Live》等待室的快節奏派對桌遊網站，採用 **可愛桌遊休閒風**、**多輪賽制（3 / 5 / 7 / 10 輪）** 與 **即時房號多人連線（WebSocket）**，沒有外部套件相依，開箱即可部署上線！

## 收錄 9 款牌桌小遊戲
- 🎈 **崩盤（氣球飛高高）**
- 🐴 **賽馬（萌寵大賽跑）**
- 🃏 **21點（甜點主廚牌桌）**
- 🎲 **幸運骰（彩虹魔法骰）**
- 🔮 **猜大小（魔法撲克接龍）**
- 🪙 **連環硬幣（星月連環翻）**
- 🎁 **盲盒對決（驚喜扭蛋PK）**
- 💣 **重砲轟炸（糖果大砲躲避戰）**
- ⛏️ **挖寶記（兔兔藏寶圖）**

---

## 🚀 免費雲端上線教學（推薦 Render 或 Zeabur）

### 步驟 1：上傳到 GitHub
1. 登入 [GitHub](https://github.com/) 建立一個新的空白 Repository（例如 `littlegame`）。
2. 在本專案資料夾開啟終端機，貼上 GitHub 給您的遠端網址並推送：
   ```bash
   git remote add origin https://github.com/<你的帳號>/<你的倉庫名稱>.git
   git push -u origin main
   ```

### 步驟 2A：使用 Render（支援本專案內附 `render.yaml` 一鍵設定）
1. 登入 [Render](https://render.com/)（可直接用 GitHub 帳號登入）。
2. 點選 **New +** → **Blueprint**（或 **Web Service**）。
3. 選擇剛推上去的 GitHub 倉庫，Render 會自動讀取 `render.yaml`：
   - Runtime: `Node`
   - Start Command: `node server.js`
   - Health Check Path: `/healthz`
   - Plan: `Free`
4. 點選 **Apply / Deploy Web Service**，約 1 分鐘後就會獲得永久公開網址（`https://xxxx.onrender.com`），支援 `wss://` 即時多人連線！

> 小提醒：Render 免費方案若 15 分鐘完全無人使用會進入休眠，下次開啟時等待約 20~30 秒喚醒即可。

### 步驟 2B：使用 Zeabur（中文介面、連線速度佳）
1. 登入 [Zeabur](https://zeabur.com/)（可用 GitHub 登入）。
2. 建立新專案 → **Deploy New Service** → **Git** → 選擇您的倉庫。
3. Zeabur 會自動偵測為 Node.js 並執行 `node server.js`，之後到 **Networking** 產生一個免費網域（`*.zeabur.app`）即可！

---

## 💻 本機測試／區網遊玩
- 雙擊 `start.bat` 或在終端機執行：
  ```bash
  node server.js
  ```
- 瀏覽器開啟 `http://localhost:3000` 即可開始遊玩。
