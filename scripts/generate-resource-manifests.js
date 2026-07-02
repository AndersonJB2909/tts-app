const fs = require('fs');
const path = require('path');

const RESOURCES = [
  { dir: path.join(__dirname, '..', 'public', 'RecursosVisuales'), extensions: new Set(['.mp4', '.webm', '.mov', '.mkv', '.m4v']), label: 'vídeo(s)' },
  { dir: path.join(__dirname, '..', 'public', 'RecursosDeAudio'), extensions: new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac']), label: 'pista(s) de audio' },
];

for (const { dir, extensions, label } of RESOURCES) {
  const names = fs
    .readdirSync(dir)
    .filter(name => extensions.has(path.extname(name).toLowerCase()));

  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(names, null, 2));
  console.log(`${path.basename(dir)}/manifest.json generado con ${names.length} ${label}.`);
}
