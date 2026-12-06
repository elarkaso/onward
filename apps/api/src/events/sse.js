import { HEARTBEAT_FRAME } from './hub.js';

/**
 * Jedno SSE spojení nad Node odpovědí (`ServerResponse` po `reply.hijack()`).
 *
 * Pomalý klient: data se hromadí v odesílací frontě odpovědi. Přesáhne-li fronta
 * `maxBufferedBytes`, nebo klient `stallMs` neodebere nic, spojení se zahodí. Klient se připojí
 * znovu a data dotáhne, takže nic nechybí a server si nedrží paměť za klienta, který nečte.
 */
export class SseConnection {
  #closed = false;
  #blockedSince = 0;
  /** @type {Array<() => void>} */
  #listeners = [];

  /**
   * @param {{ sessionId: string, ownerId: string, raw: import('node:http').ServerResponse,
   *   maxBufferedBytes: number, stallMs: number }} options
   */
  constructor({ sessionId, ownerId, raw, maxBufferedBytes, stallMs }) {
    this.sessionId = sessionId;
    this.ownerId = ownerId;
    this.raw = raw;
    this.maxBufferedBytes = maxBufferedBytes;
    this.stallMs = stallMs;
    raw.once('close', () => this.#finish());
    raw.on('error', () => this.#finish());
    raw.on('drain', () => {
      this.#blockedSince = 0;
    });
  }

  /** @param {() => void} listener volá se jednou, když spojení skončí z jakékoli příčiny */
  onClose(listener) {
    this.#listeners.push(listener);
  }

  /** Hlavičky a první bajty: prohlížeč vyvolá `open`, proxy začne předávat. */
  start(headers) {
    this.raw.writeHead(200, headers);
    this.raw.socket?.setNoDelay(true);
    this.raw.socket?.setKeepAlive(true, 30_000);
    this.raw.write('retry: 5000\n: connected\n\n');
  }

  /** @param {string} chunk */
  send(chunk) {
    if (this.#closed) return;
    if (this.raw.writableLength > this.maxBufferedBytes) return this.#destroy();
    if (!this.raw.write(chunk) && !this.#blockedSince) this.#blockedSince = Date.now();
  }

  ping() {
    if (this.#closed) return;
    if (this.#blockedSince && Date.now() - this.#blockedSince > this.stallMs) {
      return this.#destroy();
    }
    this.send(HEARTBEAT_FRAME);
  }

  /** Slušný konec (volitelně s poslední zprávou, např. `session-revoked`). */
  close(finalChunk) {
    if (this.#closed) return;
    // Slušný konec nesmí čekat na klienta, který nečte: po konci odpovědi se spojení zahodí.
    try {
      if (finalChunk && this.raw.writableLength <= this.maxBufferedBytes)
        this.raw.write(finalChunk);
      this.raw.end(() => this.raw.socket?.destroy());
      // Klient, který nečte, by jinak držel spojení i po odvolání.
      const deadline = setTimeout(() => this.raw.destroy(), 5000);
      deadline.unref();
      this.raw.once('close', () => clearTimeout(deadline));
    } catch {
      this.raw.destroy();
    }
    this.#finish();
  }

  #destroy() {
    this.raw.destroy();
    this.#finish();
  }

  #finish() {
    if (this.#closed) return;
    this.#closed = true;
    for (const listener of this.#listeners) listener();
  }
}
