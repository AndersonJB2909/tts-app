import { TestBed } from '@angular/core/testing';
import { VideoEditorService } from './video-editor.service';

describe('VideoEditorService', () => {
  let service: VideoEditorService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(VideoEditorService);
  });

  it('refuses to generate when no videos are available', async () => {
    await service.generate(new Blob(['x'], { type: 'audio/webm' }), null);
    expect(service.error()).toContain('RecursosVisuales');
    expect(service.isProcessing()).toBe(false);
  });
});
