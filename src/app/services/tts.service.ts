import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class TtsService {
  readonly isSupported = 'speechSynthesis' in window;

  private readonly _voices = signal<SpeechSynthesisVoice[]>([]);
  private readonly _isSpeaking = signal(false);
  private readonly _isPaused = signal(false);
  private readonly _isRecording = signal(false);
  private readonly _recordingError = signal('');

  readonly voices = this._voices.asReadonly();
  readonly isSpeaking = this._isSpeaking.asReadonly();
  readonly isPaused = this._isPaused.asReadonly();
  readonly isRecording = this._isRecording.asReadonly();
  readonly recordingError = this._recordingError.asReadonly();

  constructor() {
    if (!this.isSupported) return;

    const loadVoices = () => {
      const v = window.speechSynthesis.getVoices().filter(v => v.lang.startsWith('es') && v.localService);
      if (v.length > 0) this._voices.set(v);
    };

    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }

  speak(text: string, voice: SpeechSynthesisVoice | null, rate = 1): void {
    if (!this.isSupported || !text.trim()) return;
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    if (voice) utterance.voice = voice;
    utterance.rate = rate;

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

  async speakAndRecord(text: string, voice: SpeechSynthesisVoice | null, rate = 1): Promise<void> {
    if (!this.isSupported || !text.trim()) return;
    this._recordingError.set('');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
    } catch {
      // user cancelled the dialog
      return;
    }

    // discard video tracks immediately
    stream.getVideoTracks().forEach(t => t.stop());

    if (stream.getAudioTracks().length === 0) {
      stream.getTracks().forEach(t => t.stop());
      this._recordingError.set('No se capturó audio. Asegúrate de activar "Compartir audio del tab" en el diálogo.');
      return;
    }

    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(stream);

    recorder.ondataavailable = e => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    recorder.onstop = () => {
      const mimeType = recorder.mimeType || 'audio/webm';
      const blob = new Blob(chunks, { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `texto-a-voz.${mimeType.includes('ogg') ? 'ogg' : 'webm'}`;
      a.click();
      URL.revokeObjectURL(url);
      stream.getTracks().forEach(t => t.stop());
      this._isRecording.set(false);
      this._isSpeaking.set(false);
      this._isPaused.set(false);
    };

    recorder.start();
    this._isRecording.set(true);

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    if (voice) utterance.voice = voice;
    utterance.rate = rate;

    utterance.onstart = () => {
      this._isSpeaking.set(true);
      this._isPaused.set(false);
    };
    utterance.onend = () => recorder.stop();
    utterance.onerror = () => recorder.stop();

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
