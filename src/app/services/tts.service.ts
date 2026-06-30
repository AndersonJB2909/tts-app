import { Injectable, signal } from '@angular/core';

export interface TtsVoice {
  id: string;
  name: string;
  lang: string;
}

const SPANISH_VOICES: TtsVoice[] = [
  { id: 'Lucia',    name: 'Lucía',     lang: 'es-ES' },
  { id: 'Conchita', name: 'Conchita',  lang: 'es-ES' },
  { id: 'Enrique',  name: 'Enrique',   lang: 'es-ES' },
  { id: 'Mia',      name: 'Mia',       lang: 'es-MX' },
  { id: 'Lupe',     name: 'Lupe',      lang: 'es-US' },
  { id: 'Penelope', name: 'Penélope',  lang: 'es-US' },
  { id: 'Miguel',   name: 'Miguel',    lang: 'es-US' },
];

const API_BASE = 'https://api.streamelements.com/kappa/v2/speech';
const MAX_CHARS = 500;

@Injectable({ providedIn: 'root' })
export class TtsService {
  private audio: HTMLAudioElement | null = null;
  private currentBlobUrl: string | null = null;

  private readonly _voices = signal<TtsVoice[]>(SPANISH_VOICES);
  private readonly _isSpeaking = signal(false);
  private readonly _isPaused = signal(false);
  private readonly _isLoading = signal(false);
  private readonly _error = signal('');

  readonly voices = this._voices.asReadonly();
  readonly isSpeaking = this._isSpeaking.asReadonly();
  readonly isPaused = this._isPaused.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();
  readonly error = this._error.asReadonly();

  private buildUrl(text: string, voiceId: string): string {
    return `${API_BASE}?voice=${voiceId}&text=${encodeURIComponent(text)}`;
  }

  private async fetchAudio(text: string, voiceId: string): Promise<Blob> {
    const res = await fetch(this.buildUrl(text, voiceId));
    if (!res.ok) throw new Error(`Error al obtener audio (${res.status})`);
    return res.blob();
  }

  private releaseBlobUrl(): void {
    if (this.currentBlobUrl) {
      URL.revokeObjectURL(this.currentBlobUrl);
      this.currentBlobUrl = null;
    }
  }

  async speak(text: string, voice: TtsVoice, rate: number): Promise<void> {
    if (!text.trim()) return;
    this.stop();
    this._error.set('');
    this._isLoading.set(true);

    try {
      const blob = await this.fetchAudio(text.slice(0, MAX_CHARS), voice.id);
      this.releaseBlobUrl();
      this.currentBlobUrl = URL.createObjectURL(blob);

      this.audio = new Audio(this.currentBlobUrl);
      this.audio.playbackRate = rate;

      this.audio.onplay  = () => { this._isSpeaking.set(true); this._isPaused.set(false); };
      this.audio.onpause = () => { if (!this.audio?.ended) this._isPaused.set(true); };
      this.audio.onended = () => { this._isSpeaking.set(false); this._isPaused.set(false); };
      this.audio.onerror = () => {
        this._isSpeaking.set(false);
        this._isPaused.set(false);
        this._error.set('Error al reproducir el audio.');
      };

      this._isLoading.set(false);
      await this.audio.play();
    } catch {
      this._isLoading.set(false);
      this._isSpeaking.set(false);
      this._error.set('No se pudo conectar con el servicio de voz. Verifica tu conexión.');
    }
  }

  pause(): void {
    if (this.audio && this._isSpeaking() && !this._isPaused()) {
      this.audio.pause();
      this._isPaused.set(true);
    }
  }

  resume(): void {
    if (this.audio && this._isPaused()) {
      this.audio.play();
      this._isPaused.set(false);
    }
  }

  stop(): void {
    if (this.audio) {
      this.audio.pause();
      this.audio.onplay = null;
      this.audio.onpause = null;
      this.audio.onended = null;
      this.audio.onerror = null;
      this.audio = null;
    }
    this.releaseBlobUrl();
    this._isSpeaking.set(false);
    this._isPaused.set(false);
    this._isLoading.set(false);
  }

  async saveAudio(text: string, voice: TtsVoice): Promise<void> {
    if (!text.trim()) return;
    this._error.set('');
    this._isLoading.set(true);

    try {
      const blob = await this.fetchAudio(text.slice(0, MAX_CHARS), voice.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'texto-a-voz.mp3';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      this._error.set('No se pudo descargar el audio. Verifica tu conexión.');
    } finally {
      this._isLoading.set(false);
    }
  }
}
