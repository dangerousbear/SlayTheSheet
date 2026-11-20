import '@fontsource/noto-music/music.css';
import './styles.css';
import { loadMusicFont } from './render/glyphs';
import { App } from './ui/app';

async function main(): Promise<void> {
  await loadMusicFont();
  const root = document.getElementById('app');
  if (!root) throw new Error('Missing #app element');
  new App(root);
}

void main();
