import { Injectable, signal } from '@angular/core';

export interface TtsVoice {
  raw: SpeechSynthesisVoice;
  name: string;
  lang: string;
}

@Injectable({ providedIn: 'root' })
export class TtsService {
  readonly isSupported = 'speechSynthesis' in window;

  private readonly _voices     = signal<TtsVoice[]>([]);
  private readonly _isSpeaking = signal(false);
  private readonly _isPaused   = signal(false);
  private readonly _isRecording = signal(false);
  private readonly _error      = signal('');
  private readonly _lastAudioBlob = signal<Blob | null>(null);
  private readonly _lastText = signal('');

  readonly voices      = this._voices.asReadonly();
  readonly isSpeaking  = this._isSpeaking.asReadonly();
  readonly isPaused    = this._isPaused.asReadonly();
  readonly isRecording = this._isRecording.asReadonly();
  readonly error       = this._error.asReadonly();
  readonly lastAudioBlob = this._lastAudioBlob.asReadonly();
  readonly lastText      = this._lastText.asReadonly();

  constructor() {
    if (!this.isSupported) return;

    const loadVoices = () => {
      const all = window.speechSynthesis.getVoices()
        .filter(v => v.lang.startsWith('es'))
        .filter(v => !v.name.toLowerCase().includes('desktop'));

      const preferred = all.filter(v =>
        v.name.toLowerCase().includes('natural') ||
        v.name.toLowerCase().includes('google')
      );

      const source = preferred.length > 0 ? preferred : all;
      this._voices.set(source.map(v => ({ raw: v, name: v.name, lang: v.lang })));
    };

    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }

  speak(text: string, voice: TtsVoice, rate: number): void {
    if (!this.isSupported || !text.trim()) return;
    this._error.set('');
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice.raw;
    utterance.rate  = rate;

    utterance.onstart = () => { this._isSpeaking.set(true);  this._isPaused.set(false); };
    utterance.onend   = () => { this._isSpeaking.set(false); this._isPaused.set(false); };
    utterance.onerror = () => { this._isSpeaking.set(false); this._isPaused.set(false); };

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

  async saveAudio(text: string, voice: TtsVoice, rate: number): Promise<void> {
    if (!this.isSupported || !text.trim()) return;
    this._error.set('');

    // 1. Pedir captura de pantalla — el usuario debe elegir "Toda la pantalla"
    //    y activar "Compartir audio del sistema" para que incluya Web Speech API
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
    } catch {
      return; // usuario canceló el diálogo
    }

    // Descartar pistas de vídeo — solo necesitamos el audio
    stream.getVideoTracks().forEach(t => t.stop());

    if (stream.getAudioTracks().length === 0) {
      stream.getTracks().forEach(t => t.stop());
      this._error.set(
        'No se detectó audio. Selecciona "Toda la pantalla" y activa "Compartir audio del sistema".'
      );
      return;
    }

    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(stream);

    recorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
    recorder.onstop = () => {
      const mimeType = recorder.mimeType || 'audio/webm';
      const blob = new Blob(chunks, { type: mimeType });
      this._lastAudioBlob.set(blob);
      this._lastText.set(text);
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url;
      a.download = `texto-a-voz.${mimeType.includes('ogg') ? 'ogg' : 'webm'}`;
      a.click();
      URL.revokeObjectURL(url);
      stream.getTracks().forEach(t => t.stop());
      this._isRecording.set(false);
      this._isSpeaking.set(false);
      this._isPaused.set(false);
    };

    // 2. Iniciar grabación ANTES de hablar y esperar 300ms para que arranque
    recorder.start();
    this._isRecording.set(true);
    await new Promise(r => setTimeout(r, 300));

    // 3. Lanzar síntesis de voz
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice.raw;
    utterance.rate  = rate;

    utterance.onstart = () => { this._isSpeaking.set(true); this._isPaused.set(false); };

    // 4. Al terminar el habla, dar 500ms de margen y detener la grabación
    utterance.onend   = () => setTimeout(() => recorder.stop(), 500);
    utterance.onerror = () => recorder.stop();

    window.speechSynthesis.speak(utterance);
  }
}
