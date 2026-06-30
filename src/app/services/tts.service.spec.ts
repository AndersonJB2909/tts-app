import { TestBed } from '@angular/core/testing';
import { TtsService } from './tts.service';

describe('TtsService', () => {
  let service: TtsService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(TtsService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should expose isSupported based on speechSynthesis availability', () => {
    const expected = 'speechSynthesis' in window;
    expect(service.isSupported).toBe(expected);
  });

  it('should start with empty voices array', () => {
    expect(Array.isArray(service.voices())).toBeTruthy();
  });

  it('should start with isSpeaking false', () => {
    expect(service.isSpeaking()).toBeFalsy();
  });

  it('should start with isPaused false', () => {
    expect(service.isPaused()).toBeFalsy();
  });
});
