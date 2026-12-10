let apiPromise = null;

function loadApi() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return Promise.resolve(null);
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise(resolve => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT || null);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => { apiPromise = null; resolve(null); };
    document.head.appendChild(s);
  });
  return apiPromise;
}

export const YT_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };

export class YouTubePlayer {
  constructor({ onStateChange, onError } = {}) {
    this.onStateChange = onStateChange || null;
    this.onError = onError || null;
    this._player = null;
    this._ready = false;
    this._rate = 1;
    this._pendingSeek = null;
    this._pendingPlay = false;
  }

  async load(videoId, containerEl) {
    if (!videoId || !containerEl) return false;
    if (this._player && this._ready && typeof this._player.cueVideoById === 'function') {
      this._player.cueVideoById(videoId);
      return true;
    }
    this.destroy();
    const YT = await loadApi();
    if (!YT?.Player) {
      this.onError?.('unavailable');
      return false;
    }
    containerEl.innerHTML = '<div></div>';
    const target = containerEl.firstElementChild;
    return new Promise(resolve => {
      try {
        this._player = new YT.Player(target, {
          videoId,
          playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
          events: {
            onReady: () => {
              this._ready = true;
              if (this._rate !== 1) this.setPlaybackRate(this._rate);
              if (this._pendingSeek !== null) {
                this._player.seekTo(this._pendingSeek, true);
                this._pendingSeek = null;
              }
              if (this._pendingPlay) {
                this._player.playVideo();
                this._pendingPlay = false;
              }
              resolve(true);
            },
            onStateChange: e => this.onStateChange?.(e.data),
            onError: e => this.onError?.(e.data)
          }
        });
      } catch (err) {
        this.onError?.(err);
        resolve(false);
      }
    });
  }

  play() {
    if (!this._player || !this._ready) { this._pendingPlay = true; return; }
    this._player.playVideo?.();
  }

  pause() {
    this._pendingPlay = false;
    if (!this._player || !this._ready) return;
    this._player.pauseVideo?.();
  }

  seekTo(sec) {
    if (!this._player || !this._ready) { this._pendingSeek = sec; return; }
    this._player.seekTo?.(sec, true);
  }

  setPlaybackRate(rate) {
    this._rate = rate;
    if (!this._player || !this._ready) return;
    this._player.setPlaybackRate?.(rate);
  }

  getCurrentTime() {
    if (!this._player || !this._ready || typeof this._player.getCurrentTime !== 'function') return 0;
    return this._player.getCurrentTime() || 0;
  }

  getState() {
    if (!this._player || !this._ready || typeof this._player.getPlayerState !== 'function') return -1;
    return this._player.getPlayerState();
  }

  destroy() {
    this._ready = false;
    this._pendingSeek = null;
    this._pendingPlay = false;
    try { this._player?.destroy?.(); } catch {}
    this._player = null;
  }
}
