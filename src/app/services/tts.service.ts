import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class TtsService {
  readonly isSupported = 'speechSynthesis' in window;

  private readonly _voices = signal<SpeechSynthesisVoice[]>([]);
  private readonly _isSpeaking = signal(false);
  private readonly _isPaused = signal(false);

  readonly voices = this._voices.asReadonly();
  readonly isSpeaking = this._isSpeaking.asReadonly();
  readonly isPaused = this._isPaused.asReadonly();

  constructor() {
    if (!this.isSupported) return;

    const loadVoices = () => {
      const v = window.speechSynthesis.getVoices();
      if (v.length > 0) this._voices.set(v);
    };

    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }

  speak(text: string, voice: SpeechSynthesisVoice | null): void {
    if (!this.isSupported || !text.trim()) return;
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    if (voice) utterance.voice = voice;

    utterance.onstart = () => {
      this._isSpeaking.set(true);
      this._isPaused.set(false);
    };
    utterance.onend = () => {
      this._isSpeaking.set(false);
      this._isPaused.set(false);
    };
    utterance.onerror = () => {
      this._isSpeaking.set(false);
      this._isPaused.set(false);
    };

    window.speechSynthesis.speak(utterance);
  }

  pause(): void {
    if (!this.isSupported || !this._isSpeaking()) return;
    window.speechSynthesis.pause();
    this._isPaused.set(true);
  }

  resume(): void {
    if (!this.isSupported || !this._isPaused()) return;
    window.speechSynthesis.resume();
    this._isPaused.set(false);
  }

  stop(): void {
    if (!this.isSupported) return;
    window.speechSynthesis.cancel();
    this._isSpeaking.set(false);
    this._isPaused.set(false);
  }
}
