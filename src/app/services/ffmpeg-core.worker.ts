/// <reference lib="webworker" />

// Corre ffmpeg-core en este Worker (no en el hilo principal) para que la
// pestaña no se congele ("La página no responde") mientras se transcodifica
// el vídeo final. Es un Worker propio del proyecto (no de un paquete de
// node_modules) para que Angular/esbuild lo empaquete correctamente — ver
// el comentario en video-editor.service.ts sobre por qué el Worker interno
// de @ffmpeg/ffmpeg no funciona en este dev-server.

const CORE_URL = 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd/ffmpeg-core.js';
const WASM_URL = 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd/ffmpeg-core.wasm';

interface FFmpegCore {
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
  };
  ret: number;
  reset(): void;
  exec(...args: string[]): void;
  setProgress(cb: (data: { progress: number }) => void): void;
}

interface FFmpegCoreOptions {
  mainScriptUrlOrBlob: string;
}

declare const self: DedicatedWorkerGlobalScope & {
  createFFmpegCore?: (opts?: FFmpegCoreOptions) => Promise<FFmpegCore>;
};

let core: FFmpegCore | null = null;

async function ensureCore(): Promise<FFmpegCore> {
  if (core) return core;
  // Angular empaqueta este archivo como module worker, donde no existe
  // importScripts(). ffmpeg-core.js es un UMD que solo cuelga
  // `createFFmpegCore` como variable global en scripts clásicos — un
  // import() de módulo deja ese `var` encerrado en el scope del módulo,
  // sin tocar `self`. Se descarga el texto y se le añade una línea que
  // expone la variable explícitamente en `self` antes de importarlo.
  const code = await (await fetch(CORE_URL)).text();
  const blobUrl = URL.createObjectURL(
    new Blob([code, '\nself.createFFmpegCore = createFFmpegCore;'], { type: 'text/javascript' })
  );
  try {
    await import(/* @vite-ignore */ blobUrl);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
  // ffmpeg-core.js sobrescribe Module.locateFile con su propia función,
  // que solo respeta `mainScriptUrlOrBlob` (codifica ahí wasmURL/workerURL
  // en base64) — un `locateFile` normal se ignora. Dentro de un Worker
  // tampoco existe `document` para que lo detecte solo.
  core = await self.createFFmpegCore!({
    mainScriptUrlOrBlob: `${CORE_URL}#${btoa(JSON.stringify({ wasmURL: WASM_URL, workerURL: '' }))}`,
  });
  core.setProgress(({ progress }) => self.postMessage({ type: 'progress', progress }));
  return core;
}

interface RpcRequest {
  id: number;
  type: 'load' | 'writeFile' | 'exec' | 'readFile';
  payload?: any;
}

self.addEventListener('message', async (event: MessageEvent<RpcRequest>) => {
  const { id, type, payload } = event.data;
  try {
    const c = await ensureCore();
    let data: unknown = true;
    if (type === 'writeFile') {
      c.FS.writeFile(payload.path, payload.data);
    } else if (type === 'exec') {
      c.exec(...payload.args);
      data = c.ret;
      c.reset();
    } else if (type === 'readFile') {
      data = c.FS.readFile(payload.path);
    }
    self.postMessage({ id, type: 'result', data });
  } catch (e) {
    self.postMessage({ id, type: 'error', error: e instanceof Error ? e.message : String(e) });
  }
});
