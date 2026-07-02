import { Injectable, signal } from '@angular/core';
import Anthropic from '@anthropic-ai/sdk';

// El navegador no puede listar una carpeta estática por su cuenta, así que
// leemos manifiestos generados por `npm run resources:scan`
// (ver scripts/generate-resource-manifests.js).
const VIDEOS_BASE = '/RecursosVisuales';
const MANIFEST_URL = `${VIDEOS_BASE}/manifest.json`;

const MUSIC_BASE = '/RecursosDeAudio';
const MUSIC_MANIFEST_URL = `${MUSIC_BASE}/manifest.json`;
const MUSIC_VOLUME = 0.3;
// ponytail: la clave se guarda en localStorage tal cual — es una herramienta
// personal de un solo usuario en local, no una app pública con más usuarios
// cuyas claves haya que proteger entre sí.
const API_KEY_STORAGE_KEY = 'anthropic-api-key';

// ponytail: formato vertical fijo (1080x1920, tipo "shorts"). Si se necesita
// horizontal/cuadrado, exponer como parámetro cuando haga falta.
const OUTPUT_WIDTH = 1080;
const OUTPUT_HEIGHT = 1920;

// ponytail: si un clip no reporta duración válida (metadata corrupta), se
// asume esta duración para no bloquear la selección.
const FALLBACK_CLIP_SECONDS = 6;
const MAX_CLIPS = 100;

// Corre ffmpeg-core en un Worker propio (src/app/services/ffmpeg-core.worker.ts)
// en vez de en el hilo principal, para que la pestaña no se congele
// ("La página no responde") mientras se transcodifica el vídeo final.
// No usamos el paquete @ffmpeg/ffmpeg: su Worker interno hace
// `new URL('./worker.js', import.meta.url)` apuntando dentro de node_modules,
// y el dev-server de Angular/Vite resuelve mal esa ruta — el Worker nunca
// arranca y se queda cargando para siempre sin error. Un Worker que es
// código propio del proyecto sí lo empaqueta bien Angular/esbuild.
class FFmpegWorkerClient {
  private readonly worker = new Worker(new URL('./ffmpeg-core.worker', import.meta.url));
  private nextId = 0;
  private readonly pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private onProgressCb: ((progress: number) => void) | null = null;

  constructor() {
    this.worker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        this.onProgressCb?.(data.progress);
        return;
      }
      const entry = this.pending.get(data.id);
      if (!entry) return;
      this.pending.delete(data.id);
      if (data.type === 'error') entry.reject(new Error(data.error));
      else entry.resolve(data.data);
    };
  }

  onProgress(cb: (progress: number) => void): void {
    this.onProgressCb = cb;
  }

  private send(type: string, payload?: unknown): Promise<any> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, type, payload });
    });
  }

  writeFile(path: string, data: Uint8Array): Promise<void> {
    return this.send('writeFile', { path, data });
  }

  exec(...args: string[]): Promise<number> {
    return this.send('exec', { args });
  }

  readFile(path: string): Promise<Uint8Array> {
    return this.send('readFile', { path });
  }
}

async function fetchAsUint8Array(source: string | Blob): Promise<Uint8Array> {
  const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
  return new Uint8Array(await blob.arrayBuffer());
}

// ffmpeg-core no trae ningún font provider (fontconfig) disponible en este
// entorno WASM, así que el filtro `subtitles` (libass) falla en silencio
// ("can't find selected font provider"). `drawtext` con una fuente propia
// sí funciona — necesita un .ttf real, así que se descarga uno.
const FONT_URL = 'https://unpkg.com/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans-Bold.ttf';
const CAPTION_MARGIN_PX = 20;
// ponytail: 30 caracteres es un límite empírico (probado a fontsize 54 en
// 1080px de ancho) para que la línea entera quepa dentro del margen — no se
// mide el ancho real del texto. Si se cambia fontsize/OUTPUT_WIDTH, revisar.
const MAX_CAPTION_CHARS = 30;

interface CaptionCue {
  text: string;
  start: number;
  end: number;
}

function splitLongChunk(chunk: string): string[] {
  if (chunk.length <= MAX_CAPTION_CHARS) return [chunk];
  const words = chunk.split(/\s+/);
  const parts: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > MAX_CAPTION_CHARS && current) {
      parts.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) parts.push(current);
  return parts;
}

function splitIntoCaptionChunks(text: string): string[] {
  const sentences = text.match(/[^.!?\n]+[.!?]*/g)?.map(s => s.trim()).filter(Boolean) ?? [text.trim()];
  return sentences.flatMap(splitLongChunk);
}

// ponytail: sin timing real de palabras (Web Speech API no lo expone para
// audio grabado), se reparte cada frase proporcionalmente a su longitud a
// lo largo del audio. Aproximado, no palabra-por-palabra.
function buildCaptionCues(text: string, totalSeconds: number): CaptionCue[] {
  const chunks = splitIntoCaptionChunks(text);
  const totalChars = chunks.reduce((sum, c) => sum + c.length, 0) || 1;
  let t = 0;
  return chunks.map(chunk => {
    const start = t;
    const end = Math.min(totalSeconds, t + (chunk.length / totalChars) * totalSeconds);
    t = end;
    return { text: chunk, start, end };
  });
}

function buildCaptionFilter(cues: CaptionCue[]): string {
  // Centrado horizontal y vertical, con un mínimo de 20px de margen a los
  // lados (el clamp por sí solo no basta si una línea es más ancha que el
  // margen permite — por eso MAX_CAPTION_CHARS mantiene las líneas cortas).
  const x = `'max(${CAPTION_MARGIN_PX},min((w-text_w)/2,w-text_w-${CAPTION_MARGIN_PX}))'`;
  return cues
    .map((cue, i) =>
      `drawtext=fontfile=font.ttf:textfile=cap${i}.txt:x=${x}:y=(h-text_h)/2:fontsize=60:` +
      `fontcolor=yellow:borderw=6:bordercolor=black:shadowcolor=black@0.6:shadowx=2:shadowy=2:` +
      `enable='between(t,${cue.start.toFixed(3)},${cue.end.toFixed(3)})'`
    )
    .join(',');
}

const WATERMARK_TEXT = '@HISTORIAS\nCOMPLETAS';
const WATERMARK_TOP_MARGIN_PX = 50;
// ponytail: tamaño chico a propósito — es una marca de agua, no debe competir
// con el contenido del vídeo de fondo.
const WATERMARK_FONTSIZE = 36;

function buildWatermarkFilter(): string {
  // ffmpeg-core no soporta `text_align` en drawtext (falla el exec), así que
  // las dos líneas quedan alineadas a la izquierda del bloque centrado —
  // como ambas líneas tienen un largo similar, se ve prácticamente centrado.
  return (
    `drawtext=fontfile=font.ttf:textfile=watermark.txt:x=(w-text_w)/2:y=${WATERMARK_TOP_MARGIN_PX}:` +
    `fontsize=${WATERMARK_FONTSIZE}:line_spacing=4:fontcolor=black:borderw=3:bordercolor=white:shadowcolor=white:shadowx=2:shadowy=2`
  );
}

@Injectable({ providedIn: 'root' })
export class VideoEditorService {
  private worker: FFmpegWorkerClient | null = null;
  private fontLoaded = false;
  private watermarkLoaded = false;

  private readonly _videoNames = signal<string[]>([]);
  private readonly _musicNames = signal<string[]>([]);
  private readonly _isLoadingFfmpeg = signal(false);
  private readonly _isSelectingClips = signal(false);
  private readonly _isProcessing = signal(false);
  private readonly _progress = signal(0);
  private readonly _error = signal('');
  private readonly _resultUrl = signal('');
  private readonly _clipsUsed = signal(0);
  private readonly _musicUsed = signal('');
  private readonly _hasApiKey = signal(!!localStorage.getItem(API_KEY_STORAGE_KEY));

  readonly videoNames = this._videoNames.asReadonly();
  readonly musicNames = this._musicNames.asReadonly();
  readonly isLoadingFfmpeg = this._isLoadingFfmpeg.asReadonly();
  readonly isSelectingClips = this._isSelectingClips.asReadonly();
  readonly isProcessing = this._isProcessing.asReadonly();
  readonly progress = this._progress.asReadonly();
  readonly error = this._error.asReadonly();
  readonly resultUrl = this._resultUrl.asReadonly();
  readonly clipsUsed = this._clipsUsed.asReadonly();
  readonly musicUsed = this._musicUsed.asReadonly();
  readonly hasApiKey = this._hasApiKey.asReadonly();

  constructor() {
    this.refreshVideoList();
    this.refreshMusicList();
  }

  setApiKey(key: string): void {
    const trimmed = key.trim();
    if (trimmed) localStorage.setItem(API_KEY_STORAGE_KEY, trimmed);
    else localStorage.removeItem(API_KEY_STORAGE_KEY);
    this._hasApiKey.set(!!trimmed);
  }

  async refreshVideoList(): Promise<void> {
    this._error.set('');
    try {
      const res = await fetch(MANIFEST_URL, { cache: 'no-store' });
      if (!res.ok) throw new Error('manifest.json no encontrado');
      const names: string[] = await res.json();
      this._videoNames.set(names);
      if (names.length === 0) {
        this._error.set('public/RecursosVisuales no tiene vídeos. Agrega archivos y ejecuta "npm run resources:scan".');
      }
    } catch {
      this._videoNames.set([]);
      this._error.set('No se pudo leer public/RecursosVisuales/manifest.json. Ejecuta "npm run resources:scan" y recarga la página.');
    }
  }

  async refreshMusicList(): Promise<void> {
    try {
      const res = await fetch(MUSIC_MANIFEST_URL, { cache: 'no-store' });
      if (!res.ok) throw new Error('manifest.json no encontrado');
      this._musicNames.set(await res.json());
    } catch {
      this._musicNames.set([]);
    }
  }

  private videoUrl(name: string): string {
    return `${VIDEOS_BASE}/${name.split('/').map(encodeURIComponent).join('/')}`;
  }

  private musicUrl(name: string): string {
    return `${MUSIC_BASE}/${name.split('/').map(encodeURIComponent).join('/')}`;
  }

  /**
   * Le pide a Claude que elija la pista que mejor combine con el tono de la
   * historia. Si no hay API key, falla la llamada, o no hay pistas, elige
   * una al azar — la música de fondo nunca debe bloquear la generación.
   */
  private async selectMusicTrack(storyText: string): Promise<string | null> {
    const tracks = this._musicNames();
    if (tracks.length === 0) return null;

    const apiKey = localStorage.getItem(API_KEY_STORAGE_KEY);
    if (apiKey && storyText.trim()) {
      try {
        const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
        const response = await client.messages.create({
          model: 'claude-opus-4-8',
          max_tokens: 200,
          tools: [{
            name: 'select_music',
            description: 'Elige la pista de música de fondo que mejor combine con el tono de la historia.',
            input_schema: {
              type: 'object',
              properties: {
                filename: { type: 'string', enum: tracks, description: 'Nombre exacto (tal cual) del archivo elegido' },
              },
              required: ['filename'],
            },
          }],
          tool_choice: { type: 'tool', name: 'select_music' },
          messages: [{
            role: 'user',
            content:
              `Elige la pista de música de fondo que mejor combine con el tono de esta historia narrada:\n\n` +
              `"""${storyText}"""\n\nPistas disponibles:\n${tracks.join('\n')}`,
          }],
        });
        const toolUse = response.content.find(b => b.type === 'tool_use');
        const filename = (toolUse as { input?: { filename?: string } } | undefined)?.input?.filename;
        if (filename && tracks.includes(filename)) return filename;
      } catch {
        // sigue al fallback aleatorio
      }
    }
    return tracks[Math.floor(Math.random() * tracks.length)];
  }

  private probeDuration(url: string): Promise<number> {
    return new Promise(resolve => {
      const el = document.createElement('video');
      el.preload = 'metadata';
      el.muted = true;
      el.onloadedmetadata = () => {
        const d = el.duration;
        el.src = '';
        resolve(Number.isFinite(d) && d > 0 ? d : FALLBACK_CLIP_SECONDS);
      };
      el.onerror = () => resolve(FALLBACK_CLIP_SECONDS);
      el.src = url;
    });
  }

  private shuffle<T>(items: T[]): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  /** Elige clips al azar hasta cubrir la duración del audio (con repetición si el pool no alcanza). */
  private async pickClipsForDuration(targetSeconds: number): Promise<string[]> {
    const pool = this._videoNames();
    const picks: string[] = [];
    let covered = 0;
    let queue = this.shuffle(pool);

    while (covered < targetSeconds && picks.length < MAX_CLIPS) {
      if (queue.length === 0) queue = this.shuffle(pool);
      const name = queue.pop()!;
      picks.push(name);
      covered += await this.probeDuration(this.videoUrl(name));
    }
    return picks;
  }

  private getAudioDuration(audio: Blob): Promise<number> {
    return new Promise(resolve => {
      const url = URL.createObjectURL(audio);
      const el = document.createElement('audio');
      el.preload = 'metadata';
      el.onloadedmetadata = () => {
        const d = el.duration;
        URL.revokeObjectURL(url);
        resolve(Number.isFinite(d) && d > 0 ? d : 0);
      };
      el.onerror = () => { URL.revokeObjectURL(url); resolve(0); };
      el.src = url;
    });
  }

  private loadWorker(): FFmpegWorkerClient {
    if (this.worker) return this.worker;
    this._isLoadingFfmpeg.set(true);
    const worker = new FFmpegWorkerClient();
    worker.onProgress(progress => this._progress.set(Math.min(100, Math.round(progress * 100))));
    this.worker = worker;
    return worker;
  }

  async generate(audio: Blob, subtitleText: string | null, speed: number = 1, storyText: string = ''): Promise<void> {
    if (this._videoNames().length === 0) {
      this._error.set('No hay vídeos disponibles en public/RecursosVisuales.');
      return;
    }

    this._error.set('');
    this._resultUrl.set('');
    this._clipsUsed.set(0);
    this._musicUsed.set('');
    this._isProcessing.set(true);
    this._progress.set(0);

    try {
      const audioDuration = await this.getAudioDuration(audio);
      const musicTrack = await this.selectMusicTrack(storyText || subtitleText || '');
      this._musicUsed.set(musicTrack ?? '');

      this._isSelectingClips.set(true);
      // A más velocidad, cada segundo de metraje cubre menos tiempo de salida
      // (y viceversa en cámara lenta) — se pide metraje en proporción.
      const clips = await this.pickClipsForDuration((audioDuration || FALLBACK_CLIP_SECONDS) * speed);
      this._isSelectingClips.set(false);
      this._clipsUsed.set(clips.length);

      const worker = this.loadWorker();

      for (let i = 0; i < clips.length; i++) {
        await worker.writeFile(`clip${i}.mp4`, await fetchAsUint8Array(this.videoUrl(clips[i])));
        this._isLoadingFfmpeg.set(false); // el core termina de cargar en el primer mensaje al Worker
      }
      await worker.writeFile('audio.in', await fetchAsUint8Array(audio));
      if (musicTrack) {
        await worker.writeFile('music.in', await fetchAsUint8Array(this.musicUrl(musicTrack)));
      }

      if (!this.fontLoaded) {
        await worker.writeFile('font.ttf', await fetchAsUint8Array(FONT_URL));
        this.fontLoaded = true;
      }
      if (!this.watermarkLoaded) {
        await worker.writeFile('watermark.txt', new TextEncoder().encode(WATERMARK_TEXT));
        this.watermarkLoaded = true;
      }

      let cues: CaptionCue[] = [];
      if (subtitleText) {
        cues = buildCaptionCues(subtitleText, audioDuration);
        for (let i = 0; i < cues.length; i++) {
          await worker.writeFile(`cap${i}.txt`, new TextEncoder().encode(cues[i].text));
        }
      }

      // ponytail: la mezcla de audio (voz+música) se hace en un exec()
      // aparte, ANTES del paso de vídeo — no dentro del mismo filter_complex.
      // Combinar amix+loop con el filtrado de vídeo (scale/pad/concat/drawtext)
      // en una sola invocación resultó muchísimo más lento en pruebas reales;
      // separado, cada paso es rápido por sí solo.
      let audioFile = 'audio.in';
      if (musicTrack) {
        await worker.exec(
          '-y', '-i', 'audio.in', '-stream_loop', '-1', '-i', 'music.in',
          '-filter_complex',
          `[1:a]volume=${MUSIC_VOLUME}[musicq]; [0:a][musicq]amix=inputs=2:duration=first:dropout_transition=0[outa]`,
          '-map', '[outa]', '-f', 'wav', 'mixed_audio.wav'
        );
        audioFile = 'mixed_audio.wav';
      }

      const scaleFilters = clips
        .map((_, i) =>
          `[${i}:v]scale=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT}:force_original_aspect_ratio=decrease,` +
          `pad=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT}:(ow-iw)/2:(oh-ih)/2,setsar=1,setpts=PTS/${speed}[v${i}]`
        )
        .join('; ');
      const concatInputs = clips.map((_, i) => `[v${i}]`).join('');
      let filter = `${scaleFilters}; ${concatInputs}concat=n=${clips.length}:v=1:a=0[concatv]`;
      const watermarkOutLabel = cues.length > 0 ? 'watermarked' : 'outv';
      filter += `; [concatv]${buildWatermarkFilter()}[${watermarkOutLabel}]`;
      if (cues.length > 0) {
        filter += `; [watermarked]${buildCaptionFilter(cues)}[outv]`;
      }

      const args = clips.flatMap((_, i) => ['-i', `clip${i}.mp4`]);
      args.push('-i', audioFile);
      args.push(
        '-filter_complex', filter,
        '-map', '[outv]',
        '-map', `${clips.length}:a`,
        '-c:v', 'libx264', '-preset', 'veryfast',
        '-c:a', 'aac',
        '-shortest',
        'output.mp4'
      );

      const ret = await worker.exec(...args);
      if (ret !== 0) throw new Error(`ffmpeg terminó con código ${ret}`);

      const data = await worker.readFile('output.mp4');
      const blob = new Blob([new Uint8Array(data)], { type: 'video/mp4' });
      this._resultUrl.set(URL.createObjectURL(blob));
    } catch (e) {
      this._error.set('No se pudo generar el vídeo: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      this._isSelectingClips.set(false);
      this._isProcessing.set(false);
    }
  }
}
