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
  selectedVoice = signal<TtsVoice>(this.tts.voices()[0]);
  rate = signal(1);

  readonly isBusy = computed(() => this.tts.isSpeaking() || this.tts.isLoading());
  readonly canSpeak = computed(() => this.text().trim().length > 0 && !this.isBusy());
  readonly canSave  = computed(() => this.text().trim().length > 0 && !this.tts.isLoading());
  readonly canPause = computed(() => this.tts.isSpeaking() && !this.tts.isPaused());
  readonly canResume = computed(() => this.tts.isPaused());
  readonly canStop  = computed(() => this.tts.isSpeaking() || this.tts.isPaused());

  readonly statusLabel = computed(() => {
    if (this.tts.isLoading()) return 'Cargando…';
    if (this.tts.isPaused()) return 'Pausado';
    if (this.tts.isSpeaking()) return 'Reproduciendo…';
    return 'Listo';
  });

  readonly charCount = computed(() => this.text().length);
  readonly charWarning = computed(() => this.charCount() > 500);

  onTextChange(event: Event): void {
    this.text.set((event.target as HTMLTextAreaElement).value);
  }

  onVoiceChange(event: Event): void {
    const index = +(event.target as HTMLSelectElement).value;
    this.selectedVoice.set(this.tts.voices()[index]);
  }

  onRateChange(event: Event): void {
    this.rate.set(+(event.target as HTMLInputElement).value);
  }

  speak(): void {
    this.tts.speak(this.text(), this.selectedVoice(), this.rate());
  }

  pause(): void {
    this.tts.isPaused() ? this.tts.resume() : this.tts.pause();
  }

  stop(): void {
    this.tts.stop();
  }

  saveAudio(): void {
    this.tts.saveAudio(this.text(), this.selectedVoice());
  }
}
