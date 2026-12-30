'use strict';

/**
 * WebRTC mesh audio voice chat client for same-room party members.
 * Uses the existing WebSocket connection for SDP/ICE signaling.
 */
window.PartyVoice = (() => {
  const ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  let sendFn = null;
  let myId = '';
  let active = false;
  let muted = false;
  let deafened = false;
  let localStream = null;
  let audioCtx = null;
  let analyser = null;
  let vadTimer = null;
  let lastSpeaking = false;
  let onStatusChange = null;

  const peers = new Map(); // peerId -> { pc, audioEl, pendingCandidates: [] }
  const localMutedPeers = new Set();

  function init(opts) {
    sendFn = opts.send;
    myId = opts.getClientId();
    onStatusChange = opts.onStatusChange;
  }

  function isActive() {
    return active;
  }
  function isMuted() {
    return muted;
  }
  function isDeafened() {
    return deafened;
  }

  async function join(getClientId) {
    if (active) return { ok: true };
    if (getClientId) myId = getClientId();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return {
        ok: false,
        reason: window.isSecureContext
          ? '您的瀏覽器不支援麥克風語音功能。'
          : '語音聊天需要 HTTPS 安全連線（請使用 Render 公開網址或 localhost 開啟）！',
      };
    }

    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (err) {
      return {
        ok: false,
        reason:
          err && err.name === 'NotAllowedError'
            ? '請允許瀏覽器使用麥克風權限才能語音聊天喔！'
            : '找不到可用的麥克風裝置，請確認麥克風已接上。',
      };
    }

    active = true;
    muted = false;
    startSpeakingDetector();
    if (sendFn) sendFn({ type: 'voice_join', muted: false });
    if (onStatusChange) onStatusChange();
    return { ok: true };
  }

  function leave(silent = false) {
    if (!active && !localStream && peers.size === 0) return;
    active = false;
    muted = false;
    lastSpeaking = false;

    if (vadTimer) {
      clearInterval(vadTimer);
      vadTimer = null;
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
      analyser = null;
    }
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      localStream = null;
    }

    for (const peerId of Array.from(peers.keys())) {
      closePeer(peerId);
    }

    if (!silent && sendFn) {
      sendFn({ type: 'voice_leave' });
    }
    if (onStatusChange) onStatusChange();
  }

  function toggleMute() {
    if (!active || !localStream) return false;
    muted = !muted;
    localStream.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
    if (muted && lastSpeaking) {
      lastSpeaking = false;
      if (sendFn) sendFn({ type: 'voice_speaking', speaking: false });
    }
    if (sendFn) sendFn({ type: 'voice_mute', muted });
    if (onStatusChange) onStatusChange();
    return muted;
  }

  function toggleDeafen() {
    deafened = !deafened;
    for (const [pid, entry] of peers.entries()) {
      if (entry.audioEl) {
        entry.audioEl.muted = deafened || localMutedPeers.has(pid);
      }
    }
    if (onStatusChange) onStatusChange();
    return deafened;
  }

  function toggleLocalPeerMute(peerId) {
    if (localMutedPeers.has(peerId)) localMutedPeers.delete(peerId);
    else localMutedPeers.add(peerId);
    const entry = peers.get(peerId);
    if (entry && entry.audioEl) {
      entry.audioEl.muted = deafened || localMutedPeers.has(peerId);
    }
    return localMutedPeers.has(peerId);
  }

  function isPeerLocallyMuted(peerId) {
    return localMutedPeers.has(peerId);
  }

  function startSpeakingDetector() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx || !localStream) return;
      audioCtx = new AudioCtx();
      const src = audioCtx.createMediaStreamSource(localStream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      vadTimer = setInterval(() => {
        if (!active || muted || !analyser) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        const speaking = avg > 16;
        if (speaking !== lastSpeaking) {
          lastSpeaking = speaking;
          if (sendFn) sendFn({ type: 'voice_speaking', speaking });
        }
      }, 180);
    } catch (_) {
      // VAD optional
    }
  }

  function createPeer(peerId) {
    if (peers.has(peerId)) return peers.get(peerId);

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.playsInline = true;
    audioEl.muted = deafened || localMutedPeers.has(peerId);

    const entry = { pc, audioEl, pendingCandidates: [] };
    peers.set(peerId, entry);

    if (localStream) {
      localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate && sendFn) {
        sendFn({
          type: 'voice_signal',
          targetId: peerId,
          signal: { candidate: ev.candidate },
        });
      }
    };

    pc.ontrack = (ev) => {
      if (ev.streams && ev.streams[0]) {
        audioEl.srcObject = ev.streams[0];
        audioEl.play().catch(() => {});
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        closePeer(peerId);
      }
    };

    return entry;
  }

  function closePeer(peerId) {
    const entry = peers.get(peerId);
    if (!entry) return;
    try {
      entry.pc.close();
    } catch (_) {}
    if (entry.audioEl) {
      entry.audioEl.srcObject = null;
    }
    peers.delete(peerId);
  }

  // Sync existing room voice members (initiator = smaller clientId initiates offer to avoid glare)
  async function syncMembers(voiceMembers, myClientId) {
    if (myClientId) myId = myClientId;
    if (!active) return;
    const activeIds = new Set((voiceMembers || []).map((m) => m.clientId));

    for (const pid of Array.from(peers.keys())) {
      if (!activeIds.has(pid)) closePeer(pid);
    }

    for (const m of voiceMembers || []) {
      if (m.clientId === myId) continue;
      if (!peers.has(m.clientId) && myId < m.clientId) {
        await callPeer(m.clientId);
      }
    }
  }

  async function callPeer(peerId) {
    const entry = createPeer(peerId);
    try {
      const offer = await entry.pc.createOffer();
      await entry.pc.setLocalDescription(offer);
      if (sendFn) {
        sendFn({
          type: 'voice_signal',
          targetId: peerId,
          signal: { sdp: entry.pc.localDescription },
        });
      }
    } catch (_) {}
  }

  async function handlePeerJoined(peerId, myClientId) {
    if (myClientId) myId = myClientId;
    if (!active || !peerId || peerId === myId) return;
    if (myId < peerId) {
      await callPeer(peerId);
    }
  }

  function handlePeerLeft(peerId) {
    closePeer(peerId);
  }

  async function handleSignal(fromId, signal) {
    if (!active || !fromId || !signal) return;
    const entry = createPeer(fromId);
    const pc = entry.pc;

    try {
      if (signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        for (const cand of entry.pendingCandidates) {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        }
        entry.pendingCandidates = [];

        if (signal.sdp.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (sendFn) {
            sendFn({
              type: 'voice_signal',
              targetId: fromId,
              signal: { sdp: pc.localDescription },
            });
          }
        }
      } else if (signal.candidate) {
        if (pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } else {
          entry.pendingCandidates.push(signal.candidate);
        }
      }
    } catch (_) {}
  }

  return {
    init,
    isActive,
    isMuted,
    isDeafened,
    join,
    leave,
    toggleMute,
    toggleDeafen,
    toggleLocalPeerMute,
    isPeerLocallyMuted,
    syncMembers,
    handlePeerJoined,
    handlePeerLeft,
    handleSignal,
  };
})();
