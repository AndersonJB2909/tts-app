import { Component, inject, signal, computed } from '@angular/core';
import { TtsService } from './services/tts.service';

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
  selectedVoice = signal<SpeechSynthesisVoice | null>(null);

  readonly canSpeak = computed(() => this.text().trim().length > 0 && !this.tts.isSpeaking());
  readonly canPause = computed(() => this.tts.isSpeaking() && !this.tts.isPaused());
  readonly canResume = computed(() => this.tts.isPaused());
  readonly canStop = computed(() => this.tts.isSpeaking() || this.tts.isPaused());

  readonly statusLabel = computed(() => {
    if (this.tts.isPaused()) return 'Pausado';
    if (this.tts.isSpeaking()) return 'Hablando…';
    return 'Listo';
  });

  onTextChange(event: Event): void {
    this.text.set((event.target as HTMLTextAreaElement).value);
  }

  onVoiceChange(event: Event): void {
    const index = +(event.target as HTMLSelectElement).value;
    this.selectedVoice.set(this.tts.voices()[index] ?? null);
  }

  speak(): void {
    this.tts.speak(this.text(), this.selectedVoice());
  }

  pause(): void {
    if (this.tts.isPaused()) {
      this.tts.resume();
    } else {
      this.tts.pause();
    }
  }

  stop(): void {
    this.tts.stop();
  }
}
