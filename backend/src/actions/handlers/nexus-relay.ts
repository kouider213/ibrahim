import dgram                from 'dgram';
import { EventEmitter }    from 'events';
import type { Server as SocketServer, Socket } from 'socket.io';
import { processMessage }  from '../../conversation/orchestrator.js';
import { env }             from '../../config/env.js';
import { redis }           from '../../queue/queue.js';

// ── WebSocket State Machine ───────────────────────────────────────────────────

export type NexusWsState =
  | 'DISCONNECTED'       // Never connected or fully reset
  | 'ONLINE'             // Active socket, heartbeat OK
  | 'SUSPECT'            // 2 missed heartbeats — socket still alive
  | 'OFFLINE_CONFIRMED'  // 4 missed heartbeats or grace expired
  | 'RECONNECTING';      // Disconnected, within grace period

let _wsState:             NexusWsState  = 'DISCONNECTED';
let _connectionSessionId: string | null = null;
let _reconnectAttempt:    number        = 0;
let _lastOfflineReason:   string | null = null;
let _lastNotificationAt:  number        = 0;

let _nexusSocket:    Socket | null = null;
let _launcherSocket: Socket | null = null;
let _nexusMac:       string        = '';
let _nexusPublicIp:  string        = '';
let _busyTask:       string | null = null;
let _busySince:      number | null = null;

let _offlineGraceTimer: ReturnType<typeof setTimeout> | null = null;

// Silent reconnect within 60s — no notification spam
const OFFLINE_GRACE_MS   = 60 * 1_000;
// Minimum interval between same-kind Telegram notification
const NOTIFY_COOLDOWN_MS = 5 * 60 * 1_000;

let _lastNotifyKind: 'online' | 'offline' | null = null;

function _notifyNexusOnce(kind: 'online' | 'offline', message: string): void {
  const now = Date.now();
  if (_lastNotifyKind === kind && now - _lastNotificationAt < NOTIFY_COOLDOWN_MS) {
    console.log(`[NEXUS_WS] notify_suppressed kind=${kind} cooldown_remaining=${Math.round((NOTIFY_COOLDOWN_MS - (now - _lastNotificationAt)) / 1000)}s`);
    return;
  }
  _lastNotifyKind     = kind;
  _lastNotificationAt = now;
  console.log(`[NEXUS_WS] notify kind=${kind}`);
  void _sendTelegram(message);
}

export function setNexusBusy(task: string): void {
  _busyTask  = task;
  _busySince = Date.now();
}
export function clearNexusBusy(): void {
  _busyTask  = null;
  _busySince = null;
}
export function isNexusBusy(): boolean   { return _busyTask !== null; }
export function getNexusBusyTask(): string | null { return _busyTask; }
export function getNexusBusyMs(): number | null {
  return _busySince ? Date.now() - _busySince : null;
}

// ── Telemetry ─────────────────────────────────────────────────────────────────

interface NexusTelemetry {
  lastConnectedAt:      string | null;
  lastDisconnectedAt:   string | null;
  totalConnections:     number;
  totalDisconnections:  number;
  lastDisconnectReason: string | null;
  lastHostname:         string | null;
  lastSocketId:         string | null;
  lastPythonExe:        string | null;
  lastPythonVer:        string | null;
  lastHeartbeatAt:      string | null;
  lastHeartbeatLatency: number | null;
  missedHeartbeats:     number;
  lastOs:               string | null;
  lastOsRelease:        string | null;
  lastRamUsedMb:        number | null;
  lastRamTotalMb:       number | null;
  lastCpuPercent:       number | null;
  lastUptimeS:          number | null;
}

const _tel: NexusTelemetry = {
  lastConnectedAt:      null,
  lastDisconnectedAt:   null,
  totalConnections:     0,
  totalDisconnections:  0,
  lastDisconnectReason: null,
  lastHostname:         null,
  lastSocketId:         null,
  lastPythonExe:        null,
  lastPythonVer:        null,
  lastHeartbeatAt:      null,
  lastHeartbeatLatency: null,
  missedHeartbeats:     0,
  lastOs:               null,
  lastOsRelease:        null,
  lastRamUsedMb:        null,
  lastRamTotalMb:       null,
  lastCpuPercent:       null,
  lastUptimeS:          null,
};

// ── Security: blocked command patterns ───────────────────────────────────────

const _DANGEROUS_PATTERNS: RegExp[] = [
  /format\s+[a-z]:/i,
  /diskpart/i,
  /del\s+.*\/[fsq]/i,
  /rmdir\s+\/[sq]/i,
  /\brd\s+\/[sq]/i,
  /rm\s+-[rf]{1,2}\s+\//i,
  /shutdown\s+\/[rsf]/i,
  /mkformat/i,
  /bcdedit/i,
  /bootrec/i,
  /cipher\s+\/w/i,
];

function _isDangerous(cmd: string): string | null {
  for (const pat of _DANGEROUS_PATTERNS) {
    if (pat.test(cmd)) return pat.toString();
  }
  return null;
}

// ── SSE streaming EventEmitter bus ───────────────────────────────────────────
// jobId → EventEmitter; chunks emitted by PC via nexus:terminal_chunk event.

const _jobEmitters = new Map<string, EventEmitter>();

export function getOrCreateJobEmitter(jobId: string): EventEmitter {
  let em = _jobEmitters.get(jobId);
  if (!em) { em = new EventEmitter(); em.setMaxListeners(5); _jobEmitters.set(jobId, em); }
  return em;
}

export function deleteJobEmitter(jobId: string): void {
  _jobEmitters.delete(jobId);
}

// ── Job store ─────────────────────────────────────────────────────────────────

export type NexusJobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'timeout' | 'blocked';

export interface NexusJob {
  jobId:        string;
  command:      string;
  cwd:          string | null;
  status:       NexusJobStatus;
  startedAt:    string;
  completedAt?: string;
  exit_code?:   number;
  stdout?:      string;
  stderr?:      string;
  error?:       string;
  retries:      number;
}

const _jobStore = new Map<string, NexusJob>();

// ── Command Queue (offline buffering) ─────────────────────────────────────────

const MAX_QUEUE       = 20;
const MAX_QUEUE_AGE_MS = 10 * 60 * 1_000; // 10 min TTL

type NexusCommandResult = {
  ok: boolean; exit_code: number; stdout: string; stderr: string;
  command: string; jobId: string; blocked?: boolean;
};

interface CommandQueueItem {
  id:        string;
  command:   string;
  cwd?:      string;
  timeoutMs: number;
  createdAt: number;
  resolve:   (r: NexusCommandResult) => void;
  reject:    (e: Error) => void;
}

const _commandQueue: CommandQueueItem[] = [];

function _newJob(command: string, cwd?: string): NexusJob {
  const jobId = `njob_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const job: NexusJob = {
    jobId,
    command,
    cwd:       cwd ?? null,
    status:    'pending',
    startedAt: new Date().toISOString(),
    retries:   0,
  };
  // Keep only last 100 jobs
  if (_jobStore.size >= 100) {
    const oldest = _jobStore.keys().next().value;
    if (oldest) _jobStore.delete(oldest);
  }
  _jobStore.set(jobId, job);
  return job;
}

export function getNexusJob(jobId: string): NexusJob | undefined {
  return _jobStore.get(jobId);
}

export function listNexusJobs(): NexusJob[] {
  return [..._jobStore.values()];
}

// ── Heartbeat Watchdog ────────────────────────────────────────────────────────

let _heartbeatInterval: ReturnType<typeof setInterval> | null = null;

function _startHeartbeat(socket: Socket, sessionId: string): void {
  _stopHeartbeat();
  _tel.missedHeartbeats = 0;
  _heartbeatInterval = setInterval(() => {
    // Stale session guard — only active session drives heartbeat
    if (!_nexusSocket || _connectionSessionId !== sessionId) { _stopHeartbeat(); return; }

    const t0    = Date.now();
    const timer = setTimeout(() => {
      _tel.missedHeartbeats += 1;
      console.warn(`[NEXUS_WS] ping_missed missed=${_tel.missedHeartbeats}/4 session=${sessionId.slice(-6)} state=${_wsState}`);

      if (_tel.missedHeartbeats >= 2 && _wsState === 'ONLINE') {
        _wsState = 'SUSPECT';
        console.warn(`[NEXUS_WS] state=SUSPECT missed=${_tel.missedHeartbeats} session=${sessionId.slice(-6)}`);
      }
      if (_tel.missedHeartbeats >= 4) {
        console.error(`[NEXUS_WS] state=OFFLINE_CONFIRMED missed=4 forcing_disconnect session=${sessionId.slice(-6)}`);
        _wsState           = 'OFFLINE_CONFIRMED';
        _lastOfflineReason = 'heartbeat_timeout';
        _notifyNexusOnce('offline', '🖥️ *NEXUS* hors ligne — heartbeat timeout (4 pings manqués)');
        socket.disconnect(true);
        _stopHeartbeat();
      }
    }, 8_000);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (_nexusSocket as any).emit('nexus:ping', {}, (data: { time?: string; hostname?: string } | undefined) => {
      clearTimeout(timer);
      _tel.lastHeartbeatAt      = new Date().toISOString();
      _tel.lastHeartbeatLatency = Date.now() - t0;
      _tel.missedHeartbeats     = 0;

      if (_wsState === 'SUSPECT') {
        _wsState = 'ONLINE';
        console.log(`[NEXUS_WS] state=ONLINE reason=pong_recovered latency=${_tel.lastHeartbeatLatency}ms session=${sessionId.slice(-6)}`);
      }
      if (data?.hostname && data.hostname !== 'unknown') {
        _tel.lastHostname = data.hostname;
      }
      // Update Redis health key (fire-and-forget, TTL=120s — 4× heartbeat interval)
      redis.set('nexus:health', JSON.stringify({
        online:     true,
        at:         _tel.lastHeartbeatAt,
        hostname:   _tel.lastHostname,
        latency_ms: _tel.lastHeartbeatLatency,
        ram_used_mb:  _tel.lastRamUsedMb,
        cpu_percent:  _tel.lastCpuPercent,
        uptime_s:     _tel.lastUptimeS,
      }), 'EX', 120).catch(() => {});
    });
  }, 30_000);
}

function _stopHeartbeat(): void {
  if (_heartbeatInterval) {
    clearInterval(_heartbeatInterval);
    _heartbeatInterval = null;
  }
}

// ── Command Queue drain ────────────────────────────────────────────────────────

function _drainCommandQueue(): void {
  if (_commandQueue.length === 0) return;
  const now = Date.now();

  // Expire stale items first
  let expired = 0;
  while (_commandQueue.length > 0 && now - _commandQueue[0]!.createdAt > MAX_QUEUE_AGE_MS) {
    const stale = _commandQueue.shift()!;
    stale.reject(new Error(`Nexus command expired in queue after ${MAX_QUEUE_AGE_MS / 1000}s`));
    expired++;
  }
  if (expired) console.log(`[NEXUS_QUEUE] expired ${expired} stale commands`);

  const pending = _commandQueue.splice(0);
  if (pending.length === 0) return;
  console.log(`[NEXUS_QUEUE] draining ${pending.length} queued commands`);

  for (const item of pending) {
    nexusRunCommand(item.command, item.cwd, item.timeoutMs)
      .then(item.resolve)
      .catch(item.reject);
  }
}

// ── Init /nexus namespace ─────────────────────────────────────────────────────

export function initNexusRelay(io: SocketServer): void {
  const nexusNs = io.of('/nexus');

  nexusNs.use((socket, next) => {
    const token = socket.handshake.auth['token'] as string | undefined;
    if (!token || token !== env.PC_AGENT_TOKEN) {
      return next(new Error('Unauthorized'));
    }
    next();
  });

  nexusNs.on('connection', (socket: Socket) => {
    const xfwd      = socket.handshake.headers['x-forwarded-for'] as string | undefined;
    _nexusPublicIp  = (xfwd ? xfwd.split(',')[0] : socket.handshake.address).trim();
    const prevState = _wsState;
    const sessionId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    // ── Destroy stale socket (prevent duplicate listeners) ────────────────
    if (_nexusSocket && _nexusSocket.id !== socket.id) {
      console.warn(`[NEXUS_WS] stale_socket old=${_nexusSocket.id} new=${socket.id} — destroying stale`);
      _nexusSocket.removeAllListeners();
      _nexusSocket.disconnect(true);
    }

    _nexusSocket           = socket;
    _connectionSessionId   = sessionId;
    _wsState               = 'ONLINE';
    _tel.lastConnectedAt   = new Date().toISOString();
    _tel.lastSocketId      = socket.id;
    _tel.totalConnections += 1;
    _startHeartbeat(socket, sessionId);

    console.log(`[NEXUS_WS] connected socketId=${socket.id} session=${sessionId.slice(-6)} prevState=${prevState} ip=${_nexusPublicIp}`);

    // ── Cancel grace timer (fast reconnect within 60s) ───────────────────
    if (_offlineGraceTimer) {
      clearTimeout(_offlineGraceTimer);
      _offlineGraceTimer = null;
      _reconnectAttempt += 1;
      console.log(`[NEXUS_WS] reconnect_fast attempt=${_reconnectAttempt} session=${sessionId.slice(-6)}`);
    }

    // ── Drain offline command queue ───────────────────────────────────────
    if (_commandQueue.length > 0) {
      console.log(`[NEXUS_QUEUE] reconnected — draining ${_commandQueue.length} queued commands`);
      setImmediate(_drainCommandQueue);
    }

    // ── Notify ONLINE only on first connect or confirmed-offline recovery ─
    if (prevState === 'DISCONNECTED' || prevState === 'OFFLINE_CONFIRMED') {
      _notifyNexusOnce('online', '🖥️ *NEXUS* en ligne — PC connecté');
    } else {
      console.log(`[NEXUS_WS] reconnect_silent prevState=${prevState} session=${sessionId.slice(-6)} no_notify`);
    }

    // ── Register MAC + full sysinfo ───────────────────────────────────────
    socket.on('nexus:register', (data: {
      mac?: string; hostname?: string; python?: string; py_ver?: string;
      os?: string; os_release?: string;
      ram_used_mb?: number; ram_total_mb?: number; cpu_percent?: number; uptime_s?: number;
    }) => {
      _nexusMac = data?.mac ?? '';
      // Gardés en base : après un redémarrage de Railway (PC éteint), le réveil réseau en a encore besoin
      if (_nexusMac) void import('../../integrations/app-store.js')
        .then(({ kvSet }) => kvSet('nexus:last_seen', JSON.stringify({ mac: _nexusMac, ip: _nexusPublicIp, at: new Date().toISOString() })))
        .catch(() => {});
      // Rallumage du PC : mise à jour automatique de Nexus s'il a du retard
      void import('../../integrations/nexus-remote.js').then(m => m.onNexusRegistered()).catch(() => {});
      if (data?.hostname)    _tel.lastHostname    = data.hostname;
      if (data?.python)      _tel.lastPythonExe   = data.python;
      if (data?.py_ver)      _tel.lastPythonVer   = data.py_ver;
      if (data?.os)          _tel.lastOs          = data.os;
      if (data?.os_release)  _tel.lastOsRelease   = data.os_release;
      if (data?.ram_used_mb  != null) _tel.lastRamUsedMb  = data.ram_used_mb;
      if (data?.ram_total_mb != null) _tel.lastRamTotalMb = data.ram_total_mb;
      if (data?.cpu_percent  != null) _tel.lastCpuPercent = data.cpu_percent;
      if (data?.uptime_s     != null) _tel.lastUptimeS    = data.uptime_s;
      console.log(`[NEXUS] Registered: MAC=${_nexusMac} host=${_tel.lastHostname} py=${_tel.lastPythonExe} ram=${_tel.lastRamUsedMb}/${_tel.lastRamTotalMb}MB cpu=${_tel.lastCpuPercent}%`);
    });

    // ── Message NEXUS → AI → ack ──────────────────────────────────────────
    socket.on('nexus:message', async (
      data: { text: string; source?: string; session?: string },
      ack: (r: { text: string }) => void,
    ) => {
      const { text } = data;
      console.log(`[NEXUS] → AI: ${text.slice(0, 70)}`);
      try {
        const result = await processMessage(text, 'nexus-kouider', true);
        if (typeof ack === 'function') ack({ text: result.text });
      } catch (err) {
        const msg = `Erreur: ${err instanceof Error ? err.message : String(err)}`;
        console.error('[NEXUS] processMessage error:', err);
        if (typeof ack === 'function') ack({ text: msg });
      }
    });

    // ── Journal → Telegram ────────────────────────────────────────────────
    socket.on('nexus:journal', (data: { text?: string }) => {
      const text = data?.text ?? '';
      console.log(`[NEXUS journal] ${text}`);
      if (text) { _journal.push({ at: new Date().toISOString(), text: text.slice(0, 500) }); if (_journal.length > 80) _journal.shift(); }
      void _sendTelegram(`🖥️ *NEXUS*: ${text}`);
    });

    // ── Photo → Telegram ──────────────────────────────────────────────────
    socket.on('nexus:telegram_photo', (data: { image: string; caption?: string }) => {
      const { image, caption } = data;
      if (!image) return;
      console.log('[NEXUS] Photo → Telegram');
      void _sendTelegramPhoto(image, caption ?? '📸 Screenshot NEXUS');
    });

    // ── File → Telegram ───────────────────────────────────────────────────
    socket.on('nexus:telegram_file', (data: { data: string; filename: string; caption?: string }) => {
      const { data: b64, filename, caption } = data;
      if (!b64 || !filename) return;
      console.log(`[NEXUS] File → Telegram: ${filename}`);
      void _sendTelegramDocument(b64, filename, caption ?? `📎 ${filename}`);
    });

    // ── Terminal streaming chunks (PC → SSE clients) ──────────────────────
    socket.on('nexus:terminal_chunk', (data: {
      job_id: string; chunk?: string; done?: boolean; exit_code?: number;
    }) => {
      const { job_id, chunk, done, exit_code } = data ?? {};
      if (!job_id) return;
      const em = _jobEmitters.get(job_id);
      if (!em) return;
      if (chunk) em.emit('chunk', chunk);
      if (done) {
        em.emit('done', { exit_code: exit_code ?? 0 });
        // keep emitter alive 30s for late SSE clients
        setTimeout(() => deleteJobEmitter(job_id), 30_000);
      }
    });

    // ── Disconnect ────────────────────────────────────────────────────────
    socket.on('disconnect', (reason: string) => {
      // Only active session socket triggers state change
      if (_nexusSocket?.id !== socket.id) {
        console.log(`[NEXUS_WS] disconnect_ignored stale socketId=${socket.id} reason=${reason}`);
        return;
      }
      _nexusSocket              = null;
      _lastOfflineReason        = reason;
      _tel.lastDisconnectedAt   = new Date().toISOString();
      _tel.lastDisconnectReason = reason;
      _tel.totalDisconnections += 1;
      _stopHeartbeat();
      _wsState = 'RECONNECTING';

      console.log(`[NEXUS_WS] state=RECONNECTING reason=${reason} grace=${OFFLINE_GRACE_MS / 1000}s session=${_connectionSessionId?.slice(-6) ?? '?'}`);

      // Grace: if PC reconnects within 60s → no notification (transport close = Railway restart)
      if (_offlineGraceTimer) clearTimeout(_offlineGraceTimer);
      _offlineGraceTimer = setTimeout(() => {
        _offlineGraceTimer = null;
        _wsState           = 'OFFLINE_CONFIRMED';
        console.warn(`[NEXUS_WS] state=OFFLINE_CONFIRMED grace_expired reason=${reason}`);
        _notifyNexusOnce('offline', `🖥️ *NEXUS* hors ligne — ${reason}`);
      }, OFFLINE_GRACE_MS);
    });
  });
}

// ── Init /launcher namespace ──────────────────────────────────────────────────

export function initLauncherRelay(io: SocketServer): void {
  const launcherNs = io.of('/launcher');

  launcherNs.use((socket, next) => {
    const token = socket.handshake.auth['token'] as string | undefined;
    if (!token || token !== env.PC_AGENT_TOKEN) {
      return next(new Error('Unauthorized'));
    }
    next();
  });

  launcherNs.on('connection', (socket: Socket) => {
    console.log(`[LAUNCHER] Service connecté: ${socket.id}`);
    _launcherSocket = socket;
    void _sendTelegram('🚀 *NEXUS Launcher* en ligne — PC joignable');

    socket.on('launcher:hello', (data: Record<string, unknown>) => {
      const nexusRunning = data['nexus_running'] ? '✅' : '⭕';
      console.log(`[LAUNCHER] Hello — nexus_running=${data['nexus_running']} hostname=${data['hostname']}`);
      void _sendTelegram(`🚀 *Launcher* connecté — Nexus: ${nexusRunning} | Host: ${data['hostname'] ?? 'PC'}`);
    });

    socket.on('disconnect', () => {
      console.log('[LAUNCHER] Service déconnecté');
      if (_launcherSocket?.id === socket.id) _launcherSocket = null;
      void _sendTelegram('⚠️ *NEXUS Launcher* hors ligne — PC injoignable');
    });
  });
}

// ── External API ──────────────────────────────────────────────────────────────

export function isNexusOnline(): boolean   { return _nexusSocket !== null && (_wsState === 'ONLINE' || _wsState === 'SUSPECT'); }
export function getNexusWsState(): NexusWsState { return _wsState; }
export function isLauncherOnline(): boolean { return _launcherSocket !== null; }
export function getNexusMac(): string       { return _nexusMac; }
export function getNexusIp():  string       { return _nexusPublicIp; }

export function sendToNexus(event: string, data: unknown): boolean {
  if (!_nexusSocket) return false;
  _nexusSocket.emit(event, data);
  return true;
}

export function emitToNexusWithAck<T = unknown>(event: string, data: unknown, timeoutMs = 8000): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!_nexusSocket) { reject(new Error('Nexus offline')); return; }
    const timer = setTimeout(() => reject(new Error(`Nexus ack timeout (${event})`)), timeoutMs);
    _nexusSocket.emit(event, data, (response: T) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

export function getNexusStatus(): {
  online:               boolean;
  state:                NexusWsState;
  last_seen:            string | null;
  socketId:             string | null;
  publicIp:             string;
  mac:                  string;
  busy:                 boolean;
  busyTask:             string | null;
  busyMs:               number | null;
  pending_commands:     number;
  last_command_status:  NexusJobStatus | null;
  connectionSessionId:  string | null;
  reconnectAttempt:     number;
  lastOfflineReason:    string | null;
  lastNotificationAt:   string | null;
  telemetry:            NexusTelemetry;
} {
  const allJobs = [..._jobStore.values()];
  const lastJob = allJobs.length > 0 ? allJobs[allJobs.length - 1] : null;

  return {
    online:              isNexusOnline(),
    state:               _wsState,
    last_seen:           _tel.lastHeartbeatAt,
    socketId:            _nexusSocket?.id ?? null,
    publicIp:            _nexusPublicIp,
    mac:                 _nexusMac,
    busy:                _busyTask !== null,
    busyTask:            _busyTask,
    busyMs:              _busySince ? Date.now() - _busySince : null,
    pending_commands:    _commandQueue.length,
    last_command_status: lastJob?.status ?? null,
    connectionSessionId: _connectionSessionId,
    reconnectAttempt:    _reconnectAttempt,
    lastOfflineReason:   _lastOfflineReason,
    lastNotificationAt:  _lastNotificationAt > 0 ? new Date(_lastNotificationAt).toISOString() : null,
    telemetry:           { ..._tel },
  };
}

// ── nexusRunCommand ───────────────────────────────────────────────────────────

/** Run shell command on PC. Queued if offline; blocked if dangerous. */
export function nexusRunCommand(
  command:   string,
  cwd?:      string,
  timeoutMs  = 45_000,
): Promise<NexusCommandResult> {
  return new Promise((resolve, reject) => {
    if (!_nexusSocket) {
      if (_commandQueue.length >= MAX_QUEUE) {
        reject(new Error('Nexus offline — command queue full'));
        return;
      }
      const qId = `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      _commandQueue.push({ id: qId, command, cwd, timeoutMs, createdAt: Date.now(), resolve, reject });
      console.log(`[NEXUS_QUEUE] offline_queued id=${qId} total=${_commandQueue.length} cmd="${command.slice(0, 60)}"`);
      return;
    }

    // Security gate
    const blockedBy = _isDangerous(command);
    if (blockedBy) {
      const job = _newJob(command, cwd);
      job.status      = 'blocked';
      job.completedAt = new Date().toISOString();
      job.stderr      = `BLOCKED by security filter: ${blockedBy}`;
      console.warn(`[NEXUS SECURITY] Blocked: ${command.slice(0, 120)}`);
      resolve({ ok: false, exit_code: -2, stdout: '', stderr: job.stderr, command, jobId: job.jobId, blocked: true });
      return;
    }

    const job = _newJob(command, cwd);
    job.status = 'running';
    console.log(`[NEXUS_COMMAND] emit jobId=${job.jobId} timeout=${timeoutMs}ms cmd="${command.slice(0, 60)}"`);

    const timer = setTimeout(() => {
      job.status      = 'timeout';
      job.completedAt = new Date().toISOString();
      job.error       = `timeout ${timeoutMs}ms`;
      console.warn(`[NEXUS_COMMAND] timeout jobId=${job.jobId} cmd="${command.slice(0, 60)}"`);
      reject(new Error(`nexusRunCommand timeout ${timeoutMs}ms — jobId=${job.jobId}`));
    }, timeoutMs);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (_nexusSocket as any).emit(
      'nexus:run_command',
      { command, cwd: cwd ?? null, timeout: Math.max(5, Math.floor(timeoutMs / 1000) - 5) },
      (data: { ok?: boolean; exit_code?: number; stdout?: string; stderr?: string; blocked?: boolean } | undefined) => {
        clearTimeout(timer);
        job.status      = (data?.ok ?? false) ? 'completed' : 'failed';
        job.completedAt = new Date().toISOString();
        job.exit_code   = data?.exit_code ?? -1;
        job.stdout      = data?.stdout ?? '';
        job.stderr      = data?.stderr ?? '';
        console.log(`[NEXUS_COMMAND] ack jobId=${job.jobId} status=${job.status} exit=${job.exit_code} stdout_len=${job.stdout.length}`);
        resolve({
          ok:        data?.ok        ?? false,
          exit_code: data?.exit_code ?? -1,
          stdout:    data?.stdout    ?? '',
          stderr:    data?.stderr    ?? 'No ack from Nexus',
          command,
          jobId:     job.jobId,
          blocked:   data?.blocked,
        });
      },
    );
  });
}

// ── Generic emit helper ───────────────────────────────────────────────────────

function _nexusEmit<T = Record<string, unknown>>(
  event:     string,
  data:      unknown,
  timeoutMs: number,
): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!_nexusSocket) { reject(new Error('Nexus not connected')); return; }
    const timer = setTimeout(
      () => reject(new Error(`${event} timeout ${timeoutMs}ms`)),
      timeoutMs,
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (_nexusSocket as any).emit(event, data ?? {}, (result: T | undefined) => {
      clearTimeout(timer);
      resolve(result ?? ({} as T));
    });
  });
}

// ── nexusWriteFile ────────────────────────────────────────────────────────────

export function nexusWriteFile(
  filePath:  string,
  content:   string,
  timeoutMs  = 15_000,
): Promise<{ ok: boolean; path: string; size?: number; error?: string }> {
  return new Promise((resolve, reject) => {
    if (!_nexusSocket) { reject(new Error('Nexus not connected')); return; }
    const timer = setTimeout(() => reject(new Error(`nexusWriteFile timeout ${timeoutMs}ms`)), timeoutMs);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (_nexusSocket as any).emit(
      'nexus:write_file',
      { path: filePath, content },
      (data: { ok?: boolean; path?: string; size?: number; error?: string } | undefined) => {
        clearTimeout(timer);
        resolve({
          ok:    data?.ok    ?? false,
          path:  data?.path  ?? filePath,
          size:  data?.size,
          error: data?.error,
        });
      },
    );
  });
}

// ── nexusScreenshot ───────────────────────────────────────────────────────────

/**
 * Take a real desktop screenshot on the PC via the nexus:screenshot event.
 * The image is sent directly from PC → backend → Telegram (no stdout truncation).
 * Returns metadata only (size_bytes, timestamp, hostname).
 */
export function nexusScreenshot(
  caption?:  string,
  timeoutMs  = 30_000,
): Promise<{ ok: boolean; sent_to_telegram?: boolean; size_bytes?: number; timestamp?: string; hostname?: string; error?: string }> {
  return new Promise((resolve, reject) => {
    if (!_nexusSocket) { reject(new Error('Nexus not connected')); return; }
    const timer = setTimeout(() => reject(new Error(`nexusScreenshot timeout ${timeoutMs}ms`)), timeoutMs);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (_nexusSocket as any).emit(
      'nexus:screenshot',
      { caption: caption ?? `📸 NEXUS — ${new Date().toISOString()}` },
      (data: { ok?: boolean; sent_to_telegram?: boolean; size_bytes?: number; timestamp?: string; hostname?: string; error?: string } | undefined) => {
        clearTimeout(timer);
        resolve({
          ok:               data?.ok               ?? false,
          sent_to_telegram: data?.sent_to_telegram,
          size_bytes:       data?.size_bytes,
          timestamp:        data?.timestamp,
          hostname:         data?.hostname,
          error:            data?.error,
        });
      },
    );
  });
}

// ── nexusScreenshotBase64 ─────────────────────────────────────────────────────

/**
 * Take a real desktop screenshot and return the raw base64 in the ack.
 * Uses nexus:screenshot_base64 event (no Telegram send) — image returned directly.
 * Timeout: 35s (PowerShell screenshot takes ~5s on average).
 */
export function nexusScreenshotBase64(
  timeoutMs = 35_000,
): Promise<{ ok: boolean; image_base64?: string; size_bytes?: number; size_kb?: number; timestamp?: string; hostname?: string; error?: string }> {
  return _nexusEmit<{ ok?: boolean; image_base64?: string; size_bytes?: number; size_kb?: number; timestamp?: string; hostname?: string; error?: string }>(
    'nexus:screenshot_base64',
    {},
    timeoutMs,
  ).then(r => ({
    ok:           r.ok           ?? false,
    image_base64: r.image_base64,
    size_bytes:   r.size_bytes,
    size_kb:      r.size_kb,
    timestamp:    r.timestamp,
    hostname:     r.hostname,
    error:        r.error,
  }));
}

// ── nexusSysinfo ──────────────────────────────────────────────────────────────

export function nexusSysinfo(
  timeoutMs = 10_000,
): Promise<{ ok: boolean; python_executable?: string; python_version?: string; python_full?: string; hostname?: string; os?: string; os_version?: string; cwd?: string; pid?: number;
  cpu_percent?: number; ram_percent?: number; ram_used_mb?: number; ram_total_mb?: number; disk_percent?: number; disk_free_gb?: number; uptime_s?: number }> {
  return new Promise((resolve, reject) => {
    if (!_nexusSocket) { reject(new Error('Nexus not connected')); return; }
    const timer = setTimeout(() => reject(new Error(`nexusSysinfo timeout ${timeoutMs}ms`)), timeoutMs);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (_nexusSocket as any).emit(
      'nexus:sysinfo',
      {},
      (data: Record<string, unknown> | undefined) => {
        clearTimeout(timer);
        resolve({
          ok:               (data?.ok ?? false) as boolean,
          python_executable: data?.['python_executable'] as string | undefined,
          python_version:    data?.['python_version'] as string | undefined,
          python_full:       data?.['python_full'] as string | undefined,
          hostname:          data?.['hostname'] as string | undefined,
          os:                data?.['os'] as string | undefined,
          os_version:        data?.['os_version'] as string | undefined,
          cwd:               data?.['cwd'] as string | undefined,
          pid:               data?.['pid'] as number | undefined,
          cpu_percent:       data?.['cpu_percent'] as number | undefined,
          ram_percent:       data?.['ram_percent'] as number | undefined,
          ram_used_mb:       data?.['ram_used_mb'] as number | undefined,
          ram_total_mb:      data?.['ram_total_mb'] as number | undefined,
          disk_percent:      data?.['disk_percent'] as number | undefined,
          disk_free_gb:      data?.['disk_free_gb'] as number | undefined,
          uptime_s:          data?.['uptime_s'] as number | undefined,
        });
      },
    );
  });
}

// ── nexusShowWidget — afficher un widget (disque, météo, réservations, serveur) sur l'écran Nexus ──

export function nexusShowWidget(widget: string): boolean {
  if (!_nexusSocket) return false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (_nexusSocket as any).emit('nexus:widget', { widget });
  return true;
}

// ── pingNexus ─────────────────────────────────────────────────────────────────

export function pingNexus(): Promise<{ time: string; hostname: string; latency_ms: number }> {
  return new Promise((resolve, reject) => {
    if (!_nexusSocket) { reject(new Error('Nexus not connected')); return; }
    const t0 = Date.now();
    const timer = setTimeout(() => reject(new Error('Ping timeout (5s)')), 5_000);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (_nexusSocket as any).emit('nexus:ping', {}, (data: { time?: string; hostname?: string } | undefined) => {
      clearTimeout(timer);
      resolve({
        time:       data?.time     ?? new Date().toISOString(),
        hostname:   data?.hostname ?? 'unknown',
        latency_ms: Date.now() - t0,
      });
    });
  });
}

// ── wakeNexus / getLauncherStatus ─────────────────────────────────────────────

export function wakeNexus(): Promise<{ success: boolean; status: string; message: string }> {
  return new Promise((resolve, reject) => {
    if (!_launcherSocket) {
      reject(new Error('Launcher hors ligne — exécuter install-nexus-launcher.bat'));
      return;
    }
    const timer = setTimeout(() => reject(new Error('Wake timeout (30s)')), 30_000);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (_launcherSocket as any).emit('launcher:wake', {}, (data: { success?: boolean; status?: string; message?: string } | undefined) => {
      clearTimeout(timer);
      resolve({
        success: data?.success ?? false,
        status:  data?.status  ?? 'unknown',
        message: data?.message ?? 'Pas de réponse du launcher',
      });
    });
  });
}

export function getLauncherStatus(): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    if (!_launcherSocket) { reject(new Error('Launcher hors ligne')); return; }
    const timer = setTimeout(() => reject(new Error('Status timeout (8s)')), 8_000);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (_launcherSocket as any).emit('launcher:status_request', {}, (data: Record<string, unknown> | undefined) => {
      clearTimeout(timer);
      resolve(data ?? {});
    });
  });
}

// ── triggerWol ────────────────────────────────────────────────────────────────

export async function triggerWol(): Promise<{ sent: boolean; mac: string; ip: string }> {
  let mac = _nexusMac;
  let ip  = _nexusPublicIp;
  if (!mac) {
    try {
      const { kvGet } = await import('../../integrations/app-store.js');
      const last = JSON.parse((await kvGet('nexus:last_seen')) ?? '{}') as { mac?: string; ip?: string };
      mac = last.mac ?? ''; ip = ip || (last.ip ?? '');
    } catch { /* rien en base */ }
  }
  if (!mac || mac.length < 12) return { sent: false, mac, ip };
  const sent = await _sendWolPacket(mac, ip || '255.255.255.255');
  console.log(`[NEXUS WoL] Sent to ${ip || 'broadcast'} MAC=${mac} → ${sent}`);
  return { sent, mac, ip };
}

function _sendWolPacket(mac: string, ip: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const clean = mac.replace(/[^0-9a-fA-F]/g, '');
      if (clean.length !== 12) { resolve(false); return; }
      const macBuf = Buffer.from(clean, 'hex');
      const magic  = Buffer.concat([Buffer.alloc(6, 0xff), ...Array<Buffer>(16).fill(macBuf)]);
      const sock   = dgram.createSocket('udp4');
      sock.once('listening', () => {
        try {
          sock.setBroadcast(true);
          sock.send(magic, 0, magic.length, 9, ip, (err) => { sock.close(); resolve(!err); });
        } catch { sock.close(); resolve(false); }
      });
      sock.once('error', () => resolve(false));
      sock.bind();
    } catch { resolve(false); }
  });
}

// ── OS Agent — File Explorer ──────────────────────────────────────────────────

export interface OsResult { ok: boolean; job_id: string; error?: string; [k: string]: unknown }

export const nexusFileList    = (path?: string, ms = 20_000) =>
  _nexusEmit<OsResult>('nexus:file_list',   { path },              ms);

export const nexusFileSearch  = (query: string, root?: string, maxResults = 50, ms = 30_000) =>
  _nexusEmit<OsResult>('nexus:file_search', { query, root, max_results: maxResults }, ms);

export const nexusFileRead    = (path: string, ms = 15_000) =>
  _nexusEmit<OsResult>('nexus:file_read',   { path },              ms);

export const nexusFileSend    = (path: string, caption?: string, ms = 30_000) =>
  _nexusEmit<OsResult>('nexus:file_send',   { path, caption },     ms);

export const nexusFileOpen    = (path: string, ms = 10_000) =>
  _nexusEmit<OsResult>('nexus:file_open',   { path },              ms);

// ── OS Agent — Window Manager ─────────────────────────────────────────────────

export const nexusWindowList       = (ms = 10_000) =>
  _nexusEmit<OsResult>('nexus:window_list',       {},               ms);

export const nexusWindowFocus      = (title: string, ms = 10_000) =>
  _nexusEmit<OsResult>('nexus:window_focus',      { title },        ms);

export const nexusWindowClose      = (title: string, ms = 10_000) =>
  _nexusEmit<OsResult>('nexus:window_close',      { title },        ms);

export const nexusWindowScreenshot = (caption?: string, ms = 35_000) =>
  _nexusEmit<OsResult>('nexus:window_screenshot', { caption },      ms);

// ── OS Agent — Process Manager ────────────────────────────────────────────────

export const nexusProcessList = (top = 30, sort: 'ram' | 'cpu' = 'ram', ms = 15_000) =>
  _nexusEmit<OsResult>('nexus:process_list', { top, sort },                ms);

export const nexusProcessKill = (name?: string, pid?: number, ms = 10_000) =>
  _nexusEmit<OsResult>('nexus:process_kill', { name, pid },                ms);

// ── OS Agent — App Launcher ───────────────────────────────────────────────────

export const nexusAppLaunch = (app: string, ms = 15_000) =>
  _nexusEmit<OsResult>('nexus:app_launch', { app },                        ms);

export const nexusFocusApp = (app: string, ms = 10_000) =>
  _nexusEmit<OsResult>('nexus:focus_app',  { app },                        ms);

export const nexusOpenUrl = (url: string, ms = 10_000) =>
  nexusRunCommand(`cmd /c start "" "${url.replace(/"/g, '')}"`, undefined, ms);

// ── Terminal Manager ──────────────────────────────────────────────────────────

export const nexusTerminalRun = (
  command: string,
  project?: string,
  cwd?: string,
  timeoutS = 30,
  ms = (timeoutS + 10) * 1_000,
) =>
  _nexusEmit<OsResult>('nexus:terminal_run', { command, project, cwd, timeout_s: timeoutS }, ms);

// ── Remote Control — mouse/keyboard/screen ────────────────────────────────────

type InputResult = { ok: boolean; result?: string; error?: string };

export const nexusMouseMove  = (x: number, y: number, ms = 3_000) =>
  _nexusEmit<InputResult>('nexus:mouse_move',   { x, y },           ms);

export const nexusMouseClick = (x: number, y: number, button: 'left' | 'right' | 'double' = 'left', ms = 3_000, norm?: { nx: number; ny: number }) =>
  _nexusEmit<InputResult>('nexus:mouse_click',  { x, y, button, ...(norm ?? {}) }, ms);

export const nexusMouseDrag  = (from: { x: number; y: number; nx?: number; ny?: number }, to: { x: number; y: number; nx?: number; ny?: number }, ms = 5_000) =>
  _nexusEmit<InputResult>('nexus:mouse_drag', {
    x1: from.x, y1: from.y, x2: to.x, y2: to.y,
    ...(from.nx != null && from.ny != null && to.nx != null && to.ny != null ? { nx1: from.nx, ny1: from.ny, nx2: to.nx, ny2: to.ny } : {}),
  }, ms);

/**
 * Commande en français avec RÉPONSE : Nexus renvoie ce qu'il a fait (au lieu de l'envoyer seulement sur Telegram).
 * Ancienne version de Nexus (pas d'accusé) → commande envoyée sans attendre, done:false et legacy:true.
 */
export async function nexusCommandSync(text: string, waitS = 20): Promise<{ ok: boolean; done: boolean; text: string; legacy?: boolean; error?: string }> {
  try {
    const r = await _nexusEmit<{ ok?: boolean; done?: boolean; text?: string; error?: string }>(
      'nexus:command_sync', { text, timeout: waitS }, (waitS + 6) * 1_000);
    return { ok: r.ok ?? false, done: r.done ?? false, text: r.text ?? '', error: r.error };
  } catch (err) {
    if (!_nexusSocket) return { ok: false, done: false, text: '', error: 'Nexus hors ligne' };
    console.warn(`[NEXUS] command_sync sans réponse (${err instanceof Error ? err.message : err}) → envoi simple`);
    sendToNexus('nexus:command', { text, source: 'dzaryx-app' });
    return { ok: true, done: false, text: '', legacy: true };
  }
}

export const nexusMouseScroll = (direction: 'up' | 'down', amount = 3, ms = 3_000) =>
  _nexusEmit<InputResult>('nexus:mouse_scroll', { direction, amount }, ms);

export const nexusKeyPress   = (key: string, ms = 3_000) =>
  _nexusEmit<InputResult>('nexus:key_press',    { key },             ms);

export const nexusTypeText   = (text: string, ms = 15_000) =>
  _nexusEmit<InputResult>('nexus:type_text',    { text },            ms);

export const nexusHotkey     = (keys: string[], ms = 3_000) =>
  _nexusEmit<InputResult>('nexus:hotkey',       { keys },            ms);

export const nexusGetScreenSize = (ms = 5_000) =>
  _nexusEmit<{ ok: boolean; width?: number; height?: number }>('nexus:get_screen_size', {}, ms);

export const nexusScreenshotJpeg = (quality = 50, scale = 0.5, ms = 20_000) =>
  _nexusEmit<{ ok: boolean; image_base64?: string; size_kb?: number; width?: number; height?: number; timestamp?: string; error?: string }>(
    'nexus:screenshot_jpeg', { quality, scale }, ms,
  );

export const nexusClaudeCodeStart = (
  project: string,
  prompt?: string,
  timeoutS = 90,
  ms = (timeoutS + 15) * 1_000,
) =>
  _nexusEmit<OsResult>('nexus:claude_code_start', { project, prompt, timeout_s: timeoutS }, ms);

export const nexusGetEnvironment = (ms = 5_000) =>
  _nexusEmit<OsResult>('nexus:get_environment', {}, ms);

// ── OS Agent — Screen Understanding ──────────────────────────────────────────

export const nexusScreenUnderstand = (
  question?: string,
  sendToTelegram = true,
  caption?: string,
  ms = 60_000,
) => _nexusEmit<OsResult>('nexus:screen_understand', { question, send_to_telegram: sendToTelegram, caption }, ms);

// ── App notification helpers (Telegram supprimé — tout via Socket.IO) ──────────

// Journal de Nexus (ce qu'il a fait et quand) — pour l'écran MON PC de l'app
const _journal: Array<{ at: string; text: string }> = [];
export const getNexusJournal = () => _journal.slice().reverse();

async function _sendTelegram(text: string): Promise<void> {
  try {
    const { emitNexusProactive } = await import('../../notifications/mobile-push.js');
    const clean = text.replace(/\*/g, '').replace(/_/g, '').trim();
    emitNexusProactive(clean.slice(0, 120), 'info', clean, 'kouider');
  } catch { /* non-critical */ }
}

// Fichiers / photos du PC → vrai message Telegram (compte Dzaryx via tgcall) : le fichier reste 30 min en mémoire
// derrière un lien impossible à deviner, tgcall le télécharge et l'envoie en document.
const _tmpFiles = new Map<string, { buf: Buffer; name: string; at: number }>();
export function takeTmpFile(id: string): { buf: Buffer; name: string } | null {
  const f = _tmpFiles.get(id);
  return f && Date.now() - f.at < TMP_TTL ? f : null;
}
// 08/11 23h30 : un PDF gardé pendant « ne pas déranger » est parti après la fin du silence → lien expiré (404), jamais reçu.
// Le message attendu peut rester gardé des heures : le fichier vit 26 h (40 fichiers max en mémoire).
const TMP_TTL = 26 * 3600_000;
export async function queueTelegramFile(base64: string, filename: string, caption: string, voice = false): Promise<void> {
  const { randomBytes } = await import('crypto');
  for (const [k, v] of _tmpFiles) if (Date.now() - v.at > TMP_TTL) _tmpFiles.delete(k);
  while (_tmpFiles.size >= 40) _tmpFiles.delete(_tmpFiles.keys().next().value!);
  const id = randomBytes(16).toString('hex');
  _tmpFiles.set(id, { buf: Buffer.from(base64, 'base64'), name: filename, at: Date.now() });
  // 08/12 : gardé aussi en base → le lien marche même si ce fichier vient d'un autre serveur (VPS) + outil mes_documents
  await (await import('../../integrations/sent-docs.js')).saveSentDoc(id, _tmpFiles.get(id)!.buf, filename, caption).catch(e => console.warn('[docs] non gardé :', e));
  const api = process.env['PUBLIC_API_URL'] ?? 'https://ibrahim-backend-production.up.railway.app';
  const { queueTelegramMessage } = await import('../../notifications/tg-outbox.js');
  await queueTelegramMessage(caption, undefined, 'kouider', { url: `${api}/api/nexus/tmpfile/${id}`, name: filename, ...(voice ? { voice: true } : {}) });
}

async function _sendTelegramDocument(base64: string, filename: string, caption: string): Promise<void> {
  try { await queueTelegramFile(base64, filename, caption || `📎 ${filename}`); }
  catch (e) { console.warn('[NEXUS] fichier → Telegram :', e); }
}

async function _sendTelegramPhoto(base64: string, caption: string): Promise<void> {
  try {
    const { queueTelegramMessage } = await import('../../notifications/tg-outbox.js');
    if (base64.length <= 900_000) await queueTelegramMessage(caption || '📸 Capture NEXUS', base64, 'kouider');
    else await queueTelegramFile(base64, `capture-${Date.now()}.jpg`, caption || '📸 Capture NEXUS');
  } catch (e) { console.warn('[NEXUS] photo → Telegram :', e); }
}

// ── Structured notification → app ────────────────────────────────────────────

const _STATUS_ICONS = { ok: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' } as const;

export async function sendTelegramStructured(opts: {
  status:   'ok' | 'error' | 'warning' | 'info';
  title:    string;
  summary?: string;
  details?: string;
  durationMs?: number;
}): Promise<void> {
  const icon  = _STATUS_ICONS[opts.status];
  const lines: string[] = [`${icon} ${opts.title}`];
  if (opts.summary)    lines.push(opts.summary);
  if (opts.durationMs) lines.push(`Durée: ${(opts.durationMs / 1000).toFixed(1)}s`);
  if (opts.details)    lines.push(opts.details.trim().slice(0, 400));
  await _sendTelegram(lines.join('\n'));
}
