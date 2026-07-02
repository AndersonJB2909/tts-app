import { ComponentFixture, TestBed } from '@angular/core/testing';
import { App } from './app';
import { TtsService } from './services/tts.service';
import { signal } from '@angular/core';

describe('App', () => {
  let fixture: ComponentFixture<App>;
  let compiled: HTMLElement;

  const mockTtsService = {
    isSupported: true,
    voices: signal([]),
    isSpeaking: signal(false),
    isPaused: signal(false),
    isRecording: signal(false),
    error: signal(''),
    lastAudioBlob: signal(null),
    lastText: signal(''),
    speak: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    stop: vi.fn(),
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [{ provide: TtsService, useValue: mockTtsService }],
    }).compileComponents();

    fixture = TestBed.createComponent(App);
    compiled = fixture.nativeElement;
    fixture.detectChanges();
  });

  it('should create the app', () => {
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should render a textarea', () => {
    expect(compiled.querySelector('textarea')).toBeTruthy();
  });

  it('should render a voice select', () => {
    expect(compiled.querySelector('select')).toBeTruthy();
  });

  it('should render play button disabled when textarea is empty', () => {
    const btn = compiled.querySelector<HTMLButtonElement>('button.btn-play');
    expect(btn?.disabled).toBeTruthy();
  });

  it('should render stop and pause buttons disabled when not speaking', () => {
    const stop = compiled.querySelector<HTMLButtonElement>('button.btn-stop');
    const pause = compiled.querySelector<HTMLButtonElement>('button.btn-pause');
    expect(stop?.disabled).toBeTruthy();
    expect(pause?.disabled).toBeTruthy();
  });
});
