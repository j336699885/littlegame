'use strict';

const crypto = require('crypto');
const EventEmitter = require('events');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/**
 * Minimal, standards-compliant RFC 6455 WebSocket server with zero dependencies.
 */
class WebSocketConnection extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.closed = false;
    this.isAlive = true;
    this.fragments = [];
    this.fragmentOpcode = null;

    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._handleClose());
    socket.on('error', (err) => {
      this.emit('error', err);
      this._handleClose();
    });
  }

  _handleClose() {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }

  _onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const firstByte = this.buffer[0];
      const secondByte = this.buffer[1];
      const fin = (firstByte & 0x80) !== 0;
      const opcode = firstByte & 0x0f;
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        const high = this.buffer.readUInt32BE(2);
        const low = this.buffer.readUInt32BE(6);
        payloadLen = high * 0x100000000 + low;
        offset = 10;
      }

      if (payloadLen > 1024 * 1024) {
        this.close(1009, 'Payload too large');
        return;
      }

      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + payloadLen) return;

      let maskKey = null;
      if (masked) {
        maskKey = this.buffer.subarray(offset, offset + 4);
        offset += 4;
      }

      const payload = Buffer.from(this.buffer.subarray(offset, offset + payloadLen));
      this.buffer = this.buffer.subarray(offset + payloadLen);

      if (masked && maskKey) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      this._processFrame(fin, opcode, payload);
    }
  }

  _processFrame(fin, opcode, payload) {
    if (opcode === 0x8) {
      // Close frame
      this.sendFrame(0x8, Buffer.alloc(0));
      this.socket.end();
      this._handleClose();
      return;
    }
    if (opcode === 0x9) {
      // Ping -> Pong
      this.sendFrame(0xA, payload);
      return;
    }
    if (opcode === 0xA) {
      // Pong
      this.isAlive = true;
      return;
    }

    if (opcode === 0x1 || opcode === 0x2) {
      if (fin) {
        this.emit('message', opcode === 0x1 ? payload.toString('utf8') : payload);
      } else {
        this.fragmentOpcode = opcode;
        this.fragments = [payload];
      }
      return;
    }

    if (opcode === 0x0 && this.fragmentOpcode !== null) {
      this.fragments.push(payload);
      if (fin) {
        const full = Buffer.concat(this.fragments);
        const op = this.fragmentOpcode;
        this.fragments = [];
        this.fragmentOpcode = null;
        this.emit('message', op === 0x1 ? full.toString('utf8') : full);
      }
    }
  }

  sendFrame(opcode, payloadBuffer) {
    if (this.closed || this.socket.destroyed) return;
    const len = payloadBuffer.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeUInt32BE(0, 2);
      header.writeUInt32BE(len, 6);
    }
    try {
      this.socket.write(Buffer.concat([header, payloadBuffer]));
    } catch (_) {
      this._handleClose();
    }
  }

  sendText(str) {
    this.sendFrame(0x1, Buffer.from(str, 'utf8'));
  }

  sendJSON(obj) {
    this.sendText(JSON.stringify(obj));
  }

  ping() {
    this.sendFrame(0x9, Buffer.alloc(0));
  }

  close() {
    if (this.closed) return;
    this.sendFrame(0x8, Buffer.alloc(0));
    this.socket.end();
    this._handleClose();
  }
}

function attachWebSocketServer(httpServer, onConnection) {
  const clients = new Set();

  httpServer.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const upgrade = (req.headers.upgrade || '').toLowerCase();
    if (!key || upgrade !== 'websocket') {
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64');

    const headers = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
      '',
      '',
    ].join('\r\n');

    socket.write(headers);
    socket.setNoDelay(true);

    const conn = new WebSocketConnection(socket);
    clients.add(conn);
    conn.on('close', () => clients.delete(conn));
    onConnection(conn, req);
  });

  const heartbeat = setInterval(() => {
    for (const conn of clients) {
      if (!conn.isAlive) {
        conn.close();
        clients.delete(conn);
        continue;
      }
      conn.isAlive = false;
      conn.ping();
    }
  }, 25000);

  return {
    clients,
    close() {
      clearInterval(heartbeat);
      for (const conn of clients) conn.close();
    },
  };
}

module.exports = { attachWebSocketServer, WebSocketConnection };
