import { Component, inject, signal, computed } from '@angular/core';
import { TtsService, TtsVoice } from './services/tts.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  readonly tts = inject(TtsService);

  text = signal('');
  selectedVoice = signal<TtsVoice | null>(null);
  rate = signal(1);

  readonly currentVoice = computed(() => this.selectedVoice() ?? this.tts.voices()[0] ?? null);

  readonly isBusy   = computed(() => this.tts.isSpeaking() || this.tts.isRecording());
  readonly canSpeak  = computed(() => this.text().trim().length > 0 && !this.isBusy());
  readonly canSave   = computed(() => this.text().trim().length > 0 && !this.isBusy());
  readonly canPause  = computed(() => this.tts.isSpeaking() && !this.tts.isPaused());
  readonly canResume = computed(() => this.tts.isPaused());
  readonly canStop   = computed(() => this.tts.isSpeaking() || this.tts.isPaused());

  readonly statusLabel = computed(() => {
    if (this.tts.isRecording()) return 'Grabando…';
    if (this.tts.isPaused())    return 'Pausado';
    if (this.tts.isSpeaking())  return 'Reproduciendo…';
    return 'Listo';
  });

  readonly charCount   = computed(() => this.text().length);
  readonly charWarning = computed(() => this.charCount() > 500);

  onTextChange(event: Event): void {
    this.text.set((event.target as HTMLTextAreaElement).value);
  }

  onVoiceChange(event: Event): void {
    const index = +(event.target as HTMLSelectElement).value;
    this.selectedVoice.set(this.tts.voices()[index] ?? null);
  }

  onRateChange(event: Event): void {
    this.rate.set(+(event.target as HTMLInputElement).value);
  }

  speak(): void {
    const voice = this.currentVoice();
    if (voice) this.tts.speak(this.text(), voice, this.rate());
  }

  pause(): void {
    this.tts.isPaused() ? this.tts.resume() : this.tts.pause();
  }

  stop(): void {
    this.tts.stop();
  }

  saveAudio(): void {
    const voice = this.currentVoice();
    if (voice) this.tts.saveAudio(this.text(), voice, this.rate());
  }
}
