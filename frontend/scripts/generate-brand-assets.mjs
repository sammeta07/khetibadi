import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const frontendRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const logoPath = join(frontendRoot, 'public', 'logo.svg');
const logoSvg = await readFile(logoPath, 'utf8');
const logoContent = logoSvg.match(/<svg\b[^>]*>([\s\S]*?)<\/svg>/)?.[1];
const logoMark = logoSvg.match(/<g id="logo-mark">([\s\S]*?)<\/g>/)?.[1];

if (!logoContent || !logoMark) {
  throw new Error(`Could not find the SVG logo contents in ${logoPath}`);
}

const densities = [
  { folder: 'mipmap-mdpi', icon: 48, foreground: 108 },
  { folder: 'mipmap-hdpi', icon: 72, foreground: 162 },
  { folder: 'mipmap-xhdpi', icon: 96, foreground: 216 },
  { folder: 'mipmap-xxhdpi', icon: 144, foreground: 324 },
  { folder: 'mipmap-xxxhdpi', icon: 192, foreground: 432 },
];

const variants = [
  { source: 'main', label: null },
  { source: 'prod', label: null },
  { source: 'qa', label: 'TEST', ribbon: '#EF6C00' },
  { source: 'stage', label: 'STAGE', ribbon: '#1565C0' },
];

const adaptiveIconXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`;

function ribbonSvg(label, color, adaptive = false) {
  if (!label) return '';

  const x = adaptive ? 27 : 20;
  const y = adaptive ? 180 : 198;
  const width = adaptive ? 202 : 216;
  const height = adaptive ? 42 : 40;
  const fontSize = adaptive ? 26 : 29;
  const baseline = adaptive ? 208 : 225;

  return `<g aria-label="${label}">
    <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="14" fill="${color}"/>
    <text x="128" y="${baseline}" text-anchor="middle" fill="#FFFFFF" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="800" letter-spacing="1">${label}</text>
  </g>`;
}

function fullIconSvg(label, color, round = false) {
  const content = `${logoContent}${ribbonSvg(label, color)}`;
  const clip = round
    ? '<defs><clipPath id="icon-clip"><circle cx="128" cy="128" r="128"/></clipPath></defs>'
    : '';
  const group = round ? `<g clip-path="url(#icon-clip)">${content}</g>` : content;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="432" height="432" viewBox="0 0 256 256">${clip}${group}</svg>`;
}

function foregroundSvg(label, color) {
  const mark = `<g transform="translate(32 4) scale(0.74)">${logoMark}</g>`;
  const ribbon = ribbonSvg(label, color, true);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="432" height="432" viewBox="0 0 256 256">${mark}${ribbon}</svg>`;
}

async function renderPng(svg, size) {
  return sharp(Buffer.from(svg))
    .resize(size, size, { fit: 'fill' })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();
}

function createIco(images) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  let offset = header.length;
  images.forEach(({ size, data }, index) => {
    const entry = 6 + index * 16;
    header.writeUInt8(size === 256 ? 0 : size, entry);
    header.writeUInt8(size === 256 ? 0 : size, entry + 1);
    header.writeUInt8(0, entry + 2);
    header.writeUInt8(0, entry + 3);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });

  return Buffer.concat([header, ...images.map(({ data }) => data)]);
}

for (const variant of variants) {
  const resourceRoot = join(frontendRoot, 'android', 'app', 'src', variant.source, 'res');
  const cleanSvg = fullIconSvg(variant.label, variant.ribbon);
  const roundSvg = fullIconSvg(variant.label, variant.ribbon, true);
  const foreground = foregroundSvg(variant.label, variant.ribbon);

  for (const density of densities) {
    const mipmap = join(resourceRoot, density.folder);
    await mkdir(mipmap, { recursive: true });
    await Promise.all([
      writeFile(join(mipmap, 'ic_launcher.png'), await renderPng(cleanSvg, density.icon)),
      writeFile(join(mipmap, 'ic_launcher_round.png'), await renderPng(roundSvg, density.icon)),
      writeFile(
        join(mipmap, 'ic_launcher_foreground.png'),
        await renderPng(foreground, density.foreground),
      ),
    ]);
  }

  const adaptiveDirectory = join(resourceRoot, 'mipmap-anydpi-v26');
  await mkdir(adaptiveDirectory, { recursive: true });
  await Promise.all([
    writeFile(join(adaptiveDirectory, 'ic_launcher.xml'), adaptiveIconXml),
    writeFile(join(adaptiveDirectory, 'ic_launcher_round.xml'), adaptiveIconXml),
  ]);
}

const faviconImages = await Promise.all(
  [16, 32, 48, 64, 128, 256].map(async (size) => ({
    size,
    data: await renderPng(logoSvg, size),
  })),
);
await writeFile(join(frontendRoot, 'public', 'favicon.ico'), createIco(faviconImages));
