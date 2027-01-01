#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');

const ROOT = path.resolve(__dirname, '..');
const MASTER_PATH = path.join(ROOT, 'assets/branding/cafetch-master.png');
const PREVIEW_DIR = path.join(ROOT, '.local-preview-assets');
const COLORS = {
  lightBackground: [252, 244, 234],
  darkBackground: [31, 23, 18],
  brown: [85, 35, 10],
  lightLogo: [247, 242, 232],
};

// The single master is the original 1024px mark plus wordmark. The symbol is
// the top region; the wordmark starts below y=778 in the master.
const SYMBOL_CROP = { x: 268, y: 35, width: 483, height: 700 };
const ADAPTIVE_SIZE = 432; // 108dp at 4x.
const SAFE_ZONE = { left: 84, top: 84, right: 348, bottom: 348 }; // 66dp at 4x.
const ADAPTIVE_SYMBOL_BOX = { width: 256, height: 256 }; // 64dp, with 2dp margin.

const OUTPUTS = {
  icon: 'assets/images/icon.png',
  androidLegacy: 'assets/images/android-icon-legacy.png',
  androidForeground: 'assets/images/android-icon-foreground.png',
  androidBackground: 'assets/images/android-icon-background.png',
  androidMonochrome: 'assets/images/android-icon-monochrome.png',
  splashLight: 'assets/images/splash-symbol.png',
  splashDark: 'assets/images/splash-symbol-dark.png',
  favicon: 'assets/images/favicon.png',
  appleTouch: 'assets/images/apple-touch-icon.png',
  pwa192: 'assets/images/pwa-icon-192.png',
  pwa512: 'assets/images/pwa-icon-512.png',
};

function readPng(filePath) {
  return PNG.sync.read(fs.readFileSync(filePath));
}

function writePng(relativePath, png) {
  const filePath = path.join(ROOT, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function solid(width, height, color) {
  const png = new PNG({ width, height, colorType: 6 });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = color[0];
    png.data[i + 1] = color[1];
    png.data[i + 2] = color[2];
    png.data[i + 3] = 255;
  }
  return png;
}

function sourcePixel(source, x, y) {
  const clampedX = Math.max(0, Math.min(source.width - 1, x));
  const clampedY = Math.max(0, Math.min(source.height - 1, y));
  const index = (clampedY * source.width + clampedX) * 4;
  return [source.data[index], source.data[index + 1], source.data[index + 2]];
}

function logoAlpha(rgb) {
  const darkness = Math.max(0, COLORS.lightBackground[0] - rgb[0])
    + Math.max(0, COLORS.lightBackground[1] - rgb[1]);
  return Math.max(0, Math.min(255, Math.round(((darkness - 10) * 255) / 120)));
}

function sampleAlpha(source, x, y) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const samples = [
    [sourcePixel(source, x0, y0), (1 - fx) * (1 - fy)],
    [sourcePixel(source, x0 + 1, y0), fx * (1 - fy)],
    [sourcePixel(source, x0, y0 + 1), (1 - fx) * fy],
    [sourcePixel(source, x0 + 1, y0 + 1), fx * fy],
  ];
  return Math.round(samples.reduce((sum, [rgb, weight]) => sum + logoAlpha(rgb) * weight, 0));
}

function fitBox(width, height, maxWidth, maxHeight) {
  const scale = Math.min(maxWidth / width, maxHeight / height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

function renderSymbol(master, { size, maxWidth, maxHeight, color, background = null }) {
  const png = background ? solid(size, size, background) : new PNG({ width: size, height: size, colorType: 6 });
  const fitted = fitBox(SYMBOL_CROP.width, SYMBOL_CROP.height, maxWidth, maxHeight);
  const left = Math.floor((size - fitted.width) / 2);
  const top = Math.floor((size - fitted.height) / 2);

  for (let y = 0; y < fitted.height; y += 1) {
    for (let x = 0; x < fitted.width; x += 1) {
      const alpha = sampleAlpha(
        master,
        SYMBOL_CROP.x + ((x + 0.5) / fitted.width) * SYMBOL_CROP.width - 0.5,
        SYMBOL_CROP.y + ((y + 0.5) / fitted.height) * SYMBOL_CROP.height - 0.5,
      );
      const destinationX = left + x;
      const destinationY = top + y;
      const destination = (destinationY * size + destinationX) * 4;
      if (background) {
        const mix = alpha / 255;
        png.data[destination] = Math.round(background[0] * (1 - mix) + color[0] * mix);
        png.data[destination + 1] = Math.round(background[1] * (1 - mix) + color[1] * mix);
        png.data[destination + 2] = Math.round(background[2] * (1 - mix) + color[2] * mix);
        png.data[destination + 3] = 255;
      } else {
        png.data[destination] = color[0];
        png.data[destination + 1] = color[1];
        png.data[destination + 2] = color[2];
        png.data[destination + 3] = alpha;
      }
    }
  }
  return png;
}

function composite(base, overlay, left = 0, top = 0, scale = 1) {
  for (let y = 0; y < overlay.height * scale; y += 1) {
    for (let x = 0; x < overlay.width * scale; x += 1) {
      const sourceX = Math.min(overlay.width - 1, Math.floor(x / scale));
      const sourceY = Math.min(overlay.height - 1, Math.floor(y / scale));
      const source = (sourceY * overlay.width + sourceX) * 4;
      const destinationX = left + x;
      const destinationY = top + y;
      if (destinationX < 0 || destinationY < 0 || destinationX >= base.width || destinationY >= base.height) continue;
      const destination = (destinationY * base.width + destinationX) * 4;
      const alpha = overlay.data[source + 3] / 255;
      const inverse = 1 - alpha;
      base.data[destination] = Math.round(overlay.data[source] * alpha + base.data[destination] * inverse);
      base.data[destination + 1] = Math.round(overlay.data[source + 1] * alpha + base.data[destination + 1] * inverse);
      base.data[destination + 2] = Math.round(overlay.data[source + 2] * alpha + base.data[destination + 2] * inverse);
      base.data[destination + 3] = 255;
    }
  }
  return base;
}

function maskPreview(raw, shape) {
  const masked = solid(raw.width, raw.height, [108, 99, 91]);
  const radius = shape === 'xiaomi' ? 170 : 230;
  for (let y = 0; y < raw.height; y += 1) {
    for (let x = 0; x < raw.width; x += 1) {
      let inside;
      if (shape === 'pixel') {
        inside = (x - raw.width / 2) ** 2 + (y - raw.height / 2) ** 2 <= (raw.width / 2) ** 2;
      } else {
        const left = radius;
        const right = raw.width - radius - 1;
        const top = radius;
        const bottom = raw.height - radius - 1;
        const cornerX = x < left ? left : x > right ? right : x;
        const cornerY = y < top ? top : y > bottom ? bottom : y;
        inside = (x >= left && x <= right) || (y >= top && y <= bottom)
          || (x - cornerX) ** 2 + (y - cornerY) ** 2 <= radius ** 2;
      }
      if (!inside) continue;
      const source = (y * raw.width + x) * 4;
      masked.data[source] = raw.data[source];
      masked.data[source + 1] = raw.data[source + 1];
      masked.data[source + 2] = raw.data[source + 2];
    }
  }
  return masked;
}

function alphaBounds(png) {
  let minX = png.width;
  let minY = png.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      if (png.data[(y * png.width + x) * 4 + 3] === 0) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return maxX < 0 ? null : { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function validate() {
  const expected = {
    icon: [1024, 1024],
    androidLegacy: [1024, 1024],
    androidForeground: [ADAPTIVE_SIZE, ADAPTIVE_SIZE],
    androidBackground: [ADAPTIVE_SIZE, ADAPTIVE_SIZE],
    androidMonochrome: [ADAPTIVE_SIZE, ADAPTIVE_SIZE],
    splashLight: [1024, 1024],
    splashDark: [1024, 1024],
    favicon: [48, 48],
    appleTouch: [180, 180],
    pwa192: [192, 192],
    pwa512: [512, 512],
  };
  const report = {};
  for (const [name, relativePath] of Object.entries(OUTPUTS)) {
    const png = readPng(path.join(ROOT, relativePath));
    const [width, height] = expected[name];
    assert(png.width === width && png.height === height, `${relativePath}: expected ${width}x${height}, got ${png.width}x${png.height}`);
    report[name] = { size: `${png.width}x${png.height}`, alphaBounds: alphaBounds(png) };
  }

  const foreground = readPng(path.join(ROOT, OUTPUTS.androidForeground));
  const monochrome = readPng(path.join(ROOT, OUTPUTS.androidMonochrome));
  for (const [name, png] of [['androidForeground', foreground], ['androidMonochrome', monochrome]]) {
    const bounds = alphaBounds(png);
    assert(bounds, `${name}: artwork is empty`);
    assert(bounds.minX >= SAFE_ZONE.left && bounds.minY >= SAFE_ZONE.top
      && bounds.maxX < SAFE_ZONE.right && bounds.maxY < SAFE_ZONE.bottom,
    `${name}: ${JSON.stringify(bounds)} escapes the 66dp safe zone ${JSON.stringify(SAFE_ZONE)}`);
    assert(Math.max(bounds.width, bounds.height) >= 192, `${name}: artwork is smaller than the 48dp minimum`);
    report[name].safeZone = SAFE_ZONE;
  }

  const background = readPng(path.join(ROOT, OUTPUTS.androidBackground));
  for (let i = 0; i < background.data.length; i += 4) {
    assert(background.data[i] === COLORS.lightBackground[0]
      && background.data[i + 1] === COLORS.lightBackground[1]
      && background.data[i + 2] === COLORS.lightBackground[2]
      && background.data[i + 3] === 255,
    'android-icon-background.png must be a solid #FCF4EA layer');
  }

  console.log(JSON.stringify(report, null, 2));
}

function generate() {
  const master = readPng(MASTER_PATH);
  assert(master.width === 1024 && master.height === 1024, 'The Cafetch master must be 1024x1024 PNG');

  writePng(OUTPUTS.icon, renderSymbol(master, {
    size: 1024, maxWidth: 579, maxHeight: 838, color: COLORS.brown, background: COLORS.lightBackground,
  }));
  writePng(OUTPUTS.androidLegacy, renderSymbol(master, {
    size: 1024, maxWidth: 432, maxHeight: 606, color: COLORS.brown, background: COLORS.lightBackground,
  }));
  writePng(OUTPUTS.androidForeground, renderSymbol(master, {
    size: ADAPTIVE_SIZE, maxWidth: ADAPTIVE_SYMBOL_BOX.width, maxHeight: ADAPTIVE_SYMBOL_BOX.height, color: COLORS.brown,
  }));
  writePng(OUTPUTS.androidBackground, solid(ADAPTIVE_SIZE, ADAPTIVE_SIZE, COLORS.lightBackground));
  writePng(OUTPUTS.androidMonochrome, renderSymbol(master, {
    size: ADAPTIVE_SIZE, maxWidth: ADAPTIVE_SYMBOL_BOX.width, maxHeight: ADAPTIVE_SYMBOL_BOX.height, color: [0, 0, 0],
  }));
  writePng(OUTPUTS.splashLight, renderSymbol(master, {
    size: 1024, maxWidth: 579, maxHeight: 838, color: COLORS.brown,
  }));
  writePng(OUTPUTS.splashDark, renderSymbol(master, {
    size: 1024, maxWidth: 579, maxHeight: 838, color: COLORS.lightLogo,
  }));
  writePng(OUTPUTS.favicon, renderSymbol(master, {
    size: 48, maxWidth: 27, maxHeight: 39, color: COLORS.brown, background: COLORS.lightBackground,
  }));
  writePng(OUTPUTS.appleTouch, renderSymbol(master, {
    size: 180, maxWidth: 102, maxHeight: 148, color: COLORS.brown, background: COLORS.lightBackground,
  }));
  writePng(OUTPUTS.pwa192, renderSymbol(master, {
    size: 192, maxWidth: 108, maxHeight: 157, color: COLORS.brown, background: COLORS.lightBackground,
  }));
  writePng(OUTPUTS.pwa512, renderSymbol(master, {
    size: 512, maxWidth: 289, maxHeight: 420, color: COLORS.brown, background: COLORS.lightBackground,
  }));

  fs.mkdirSync(PREVIEW_DIR, { recursive: true });
  const foreground = readPng(path.join(ROOT, OUTPUTS.androidForeground));
  const legacy = readPng(path.join(ROOT, OUTPUTS.androidLegacy));
  const lightSplash = readPng(path.join(ROOT, OUTPUTS.splashLight));
  const darkSplash = readPng(path.join(ROOT, OUTPUTS.splashDark));
  const adaptiveRaw = composite(solid(1024, 1024, COLORS.lightBackground), foreground, 0, 0, 1024 / ADAPTIVE_SIZE);
  for (const shape of ['pixel', 'samsung', 'xiaomi']) {
    fs.writeFileSync(path.join(PREVIEW_DIR, `adaptive-${shape}-masked-preview.png`), PNG.sync.write(maskPreview(adaptiveRaw, shape === 'pixel' ? 'pixel' : shape)));
  }
  for (const shape of ['pixel', 'samsung', 'xiaomi']) {
    fs.writeFileSync(path.join(PREVIEW_DIR, `legacy-${shape}-masked-preview.png`), PNG.sync.write(maskPreview(legacy, shape === 'pixel' ? 'pixel' : shape)));
  }
  fs.writeFileSync(path.join(PREVIEW_DIR, 'splash-light-android-preview.png'), PNG.sync.write(composite(solid(1080, 1920, COLORS.lightBackground), lightSplash, 150, 570, 780 / 1024)));
  fs.writeFileSync(path.join(PREVIEW_DIR, 'splash-dark-android-preview.png'), PNG.sync.write(composite(solid(1080, 1920, COLORS.darkBackground), darkSplash, 150, 570, 780 / 1024)));
  fs.writeFileSync(path.join(PREVIEW_DIR, 'ios-icon-preview.png'), PNG.sync.write(maskPreview(readPng(path.join(ROOT, OUTPUTS.icon)), 'samsung')));
  fs.writeFileSync(path.join(PREVIEW_DIR, 'pwa-icon-preview.png'), PNG.sync.write(readPng(path.join(ROOT, OUTPUTS.pwa512))));
}

const command = process.argv[2] || 'validate';
if (command === 'generate') {
  generate();
  validate();
} else if (command === 'validate') {
  validate();
} else {
  console.error('Usage: node scripts/brand-assets.cjs [generate|validate]');
  process.exitCode = 2;
}
