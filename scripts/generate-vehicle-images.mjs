// Gera as variantes WebP (400w/800w) das imagens da Garagem a partir
// dos JPG originais em public/. Os .webp são artefatos de build
// (gitignored): nascem aqui no predev/prebuild, local, Vercel e CI.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const SOURCES = ['fz25-2026-3d', 'car-2026-3d'];
const WIDTHS = [400, 800];

for (const base of SOURCES) {
  const src = join(publicDir, `${base}.jpg`);
  if (!existsSync(src)) {
    console.warn(`[vehicle-images] origem não encontrada, pulando: ${base}.jpg`);
    continue;
  }
  for (const width of WIDTHS) {
    const out = join(publicDir, `${base}-${width}.webp`);
    await sharp(src).resize({ width }).webp({ quality: 80 }).toFile(out);
    console.log(`[vehicle-images] ${base}-${width}.webp`);
  }
}
