/**
 * Ephemeral Live Voice Capture using browser Web Speech API (SpeechRecognition).
 * Captures spoken agreements hands-free into SpitShake's rolling memory buffer;
 * audio is never recorded or stored, and text auto-expires unless both parties shake.
 */
export class VoiceCapture {
  constructor({ onFinalTranscript, onInterimTranscript, onStatusChange } = {}) {
    this.onFinalTranscript = onFinalTranscript || (() => {});
    this.onInterimTranscript = onInterimTranscript || (() => {});
    this.onStatusChange = onStatusChange || (() => {});

    this.SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
    this.supported = Boolean(this.SpeechRec);
    this.listening = false;
    this._wantListening = false;
    this.recognition = null;
    this._restartTimer = null;
  }

  start() {
    if (!this.supported) {
      this.onStatusChange({ listening: false, error: 'Voice capture requires Chrome, Edge, or Safari.' });
      return false;
    }
    if (this._wantListening) return true;

    this._wantListening = true;
    this._spawnRecognition();
    return true;
  }

  stop() {
    this._wantListening = false;
    clearTimeout(this._restartTimer);
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.stop();
      } catch {
        // Ignore stop race
      }
      this.recognition = null;
    }
    this.listening = false;
    this.onInterimTranscript('');
    this.onStatusChange({ listening: false, error: null });
  }

  toggle() {
    if (this._wantListening) {
      this.stop();
      return false;
    }
    return this.start();
  }

  _spawnRecognition() {
    if (!this._wantListening || !this.SpeechRec) return;

    const rec = new this.SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || 'en-US';
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      this.listening = true;
      this.onStatusChange({ listening: true, error: null });
    };

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = (res[0]?.transcript || '').trim();
        if (!transcript) continue;
        if (res.isFinal) {
          this.onFinalTranscript(transcript);
        } else {
          interim += (interim ? ' ' : '') + transcript;
        }
      }
      this.onInterimTranscript(interim);
    };

    rec.onerror = (event) => {
      const code = event?.error || 'unknown';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        this._wantListening = false;
        this.listening = false;
        this.onInterimTranscript('');
        this.onStatusChange({
          listening: false,
          error: 'Microphone permission denied — allow mic access to use voice capture.'
        });
        return;
      }
      if (code === 'no-speech' || code === 'aborted') {
        // Harmless silence timeout; onend will restart smoothly
        return;
      }
      this.onStatusChange({ listening: this.listening, error: `Voice hiccup (${code}), retrying…` });
    };

    rec.onend = () => {
      this.listening = false;
      this.onInterimTranscript('');
      if (this._wantListening) {
        clearTimeout(this._restartTimer);
        this._restartTimer = setTimeout(() => this._spawnRecognition(), 250);
      } else {
        this.onStatusChange({ listening: false, error: null });
      }
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch {
      clearTimeout(this._restartTimer);
      this._restartTimer = setTimeout(() => this._spawnRecognition(), 400);
    }
  }
}
