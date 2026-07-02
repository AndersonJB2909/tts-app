import { Component, inject, signal, computed, effect } from '@angular/core';
import { TtsService } from '../services/tts.service';
import { VideoEditorService } from '../services/video-editor.service';

@Component({
  selector: 'app-video-editor',
  standalone: true,
  imports: [],
  templateUrl: './video-editor.html',
  styleUrl: './video-editor.css',
})
export class VideoEditor {
  readonly tts = inject(TtsService);
  readonly editor = inject(VideoEditorService);

  private manualAudio = signal<File | null>(null);
  includeSubtitles = signal(true);
  captionText = signal('');
  videoSpeed = signal(1);

  readonly audioBlob = computed<Blob | null>(() => this.manualAudio() ?? this.tts.lastAudioBlob());
  readonly audioSourceLabel = computed(() =>
    this.manualAudio() ? this.manualAudio()!.name : (this.tts.lastAudioBlob() ? 'audio generado por texto a voz' : '')
  );

  readonly subtitlesAvailable = computed(() => this.captionText().trim().length > 0);

  readonly canGenerate = computed(() =>
    this.editor.videoNames().length > 0 &&
    this.audioBlob() !== null &&
    !this.editor.isProcessing()
  );

  constructor() {
    // Autocompleta el texto de subtítulos con el de la sección de texto a voz;
    // el usuario puede editarlo o escribir el suyo (p.ej. si sube el audio a mano).
    effect(() => this.captionText.set(this.tts.lastText()));
  }

  onAudioFileChange(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.manualAudio.set(file);
  }

  onIncludeSubtitlesChange(event: Event): void {
    this.includeSubtitles.set((event.target as HTMLInputElement).checked);
  }

  onCaptionTextChange(event: Event): void {
    this.captionText.set((event.target as HTMLTextAreaElement).value);
  }

  onVideoSpeedChange(event: Event): void {
    this.videoSpeed.set(+(event.target as HTMLInputElement).value);
  }

  onApiKeyChange(event: Event): void {
    this.editor.setApiKey((event.target as HTMLInputElement).value);
  }

  refreshVideoList(): void {
    this.editor.refreshVideoList();
  }

  generate(): void {
    const audio = this.audioBlob();
    if (!audio) return;
    const subtitleText = this.includeSubtitles() && this.subtitlesAvailable() ? this.captionText().trim() : null;
    this.editor.generate(audio, subtitleText, this.videoSpeed(), this.captionText().trim());
  }
}
