import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const rootDir = process.cwd();
const prepareOnly = process.argv.includes('--prepare-assets');
const forceOverwrite = process.argv.includes('--force');

function getCliArg(flagName) {
  const prefix = `--${flagName}=`;
  const exact = process.argv.find((arg) => arg.startsWith(prefix));
  if (exact) {
    return exact.slice(prefix.length).trim();
  }
  const idx = process.argv.indexOf(`--${flagName}`);
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1].trim();
  }
  return '';
}

function commandExists(cmd) {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function isPngFile(filePath) {
  if (!fs.existsSync(filePath)) return false;
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(8);
    const bytesRead = fs.readSync(fd, buf, 0, 8, 0);
    if (bytesRead < 8) return false;
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  } finally {
    fs.closeSync(fd);
  }
}

async function downloadLogo(logoUrl, destPath) {
  let parsed;
  try {
    parsed = new URL(logoUrl);
  } catch {
    throw new Error(`Invalid logo_url provided: ${logoUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported logo_url protocol: ${parsed.protocol}`);
  }

  const response = await fetch(parsed.toString(), {
    headers: {
      'User-Agent': 'WebStack-Client-Builder/1.0',
      Accept: 'image/*,*/*;q=0.8',
    },
  });
  if (!response.ok) {
    throw new Error(`Failed to download logo_url (${response.status} ${response.statusText})`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.length === 0) {
    throw new Error('Downloaded logo_url is empty.');
  }
  fs.writeFileSync(destPath, buffer);
}

async function renderSquarePng(inputPath, outputPath, size, background = 'none') {
  const paddedSize = Math.round(size * 0.84);

  if (commandExists('magick')) {
    execFileSync(
      'magick',
      [
        inputPath,
        '-background',
        background,
        '-gravity',
        'center',
        '-resize',
        `${paddedSize}x${paddedSize}`,
        '-extent',
        `${size}x${size}`,
        `PNG32:${outputPath}`,
      ],
      { stdio: 'pipe' }
    );
    return;
  }

  if (commandExists('convert')) {
    execFileSync(
      'convert',
      [
        inputPath,
        '-background',
        background,
        '-gravity',
        'center',
        '-resize',
        `${paddedSize}x${paddedSize}`,
        '-extent',
        `${size}x${size}`,
        `PNG32:${outputPath}`,
      ],
      { stdio: 'pipe' }
    );
    return;
  }

  if (commandExists('python3')) {
    try {
      const pyScript = [
        'import sys',
        'from PIL import Image, ImageOps',
        'src, dst, size, padded, bg = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]',
        'img = Image.open(src).convert("RGBA")',
        'contained = ImageOps.contain(img, (padded, padded))',
        'bg_rgba = (255, 255, 255, 255) if bg == "white" else (0, 0, 0, 0)',
        'canvas = Image.new("RGBA", (size, size), bg_rgba)',
        'offset = ((size - contained.width) // 2, (size - contained.height) // 2)',
        'canvas.paste(contained, offset, contained)',
        'canvas.save(dst, "PNG")',
      ].join('; ');
      execFileSync(
        'python3',
        ['-c', pyScript, inputPath, outputPath, String(size), String(paddedSize), background],
        { stdio: 'pipe' }
      );
      return;
    } catch {
      // Fallback to sharp or raw copy below
    }
  }

  try {
    const sharpMod = await import('sharp');
    const sharp = sharpMod.default;
    const bgColor =
      background === 'white'
        ? { r: 255, g: 255, b: 255, alpha: 1 }
        : { r: 0, g: 0, b: 0, alpha: 0 };
    const resized = await sharp(inputPath)
      .resize(paddedSize, paddedSize, { fit: 'contain', background: bgColor })
      .toBuffer();
    await sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background: bgColor,
      },
    })
      .composite([{ input: resized, gravity: 'center' }])
      .png()
      .toFile(outputPath);
    return;
  } catch {
    // sharp not installed
  }

  if (isPngFile(inputPath)) {
    fs.copyFileSync(inputPath, outputPath);
    console.warn(
      `[warn] ImageMagick/Pillow/sharp not available; copied PNG directly to ${outputPath}`
    );
    return;
  }

  throw new Error(
    `Cannot convert ${inputPath} to PNG (${size}x${size}) because ImageMagick, Pillow, or sharp is not installed.`
  );
}

async function prepareCapacitorAssets() {
  const assetsDir = path.join(rootDir, 'assets');
  const logoSrc = path.join(
    rootDir,
    'public',
    'assets',
    'aistudio',
    'webstack-logo_e36329d4.png'
  );
  const pwaIconSrc = path.join(rootDir, 'public', 'pwa-512x512.png');
  const defaultSourceIcon = fs.existsSync(logoSrc) ? logoSrc : pwaIconSrc;

  const customLogoUrl =
    getCliArg('logo-url') ||
    (process.env.LOGO_URL || process.env.TENANT_LOGO_URL || '').trim();

  fs.mkdirSync(assetsDir, { recursive: true });

  let sourceIcon = defaultSourceIcon;
  let downloadedTempPath = '';
  const hasCustomLogo = Boolean(customLogoUrl);

  if (hasCustomLogo) {
    downloadedTempPath = path.join(assetsDir, '_downloaded_logo_tmp');
    console.log(`Downloading custom tenant logo from: ${customLogoUrl}`);
    await downloadLogo(customLogoUrl, downloadedTempPath);
    sourceIcon = downloadedTempPath;
  } else if (!fs.existsSync(sourceIcon)) {
    throw new Error('Missing WebStack logo source image for Capacitor assets.');
  }

  try {
    const storeIconDest = path.join(assetsDir, 'store-icon-512.png');
    await renderSquarePng(sourceIcon, storeIconDest, 512, 'white');
    console.log(`Generated 512x512 Play Store icon: ${storeIconDest}`);

    const assetSpecs = [
      { name: 'icon-only.png', size: 1024, bg: 'white' },
      { name: 'icon-foreground.png', size: 1024, bg: 'none' },
      { name: 'splash.png', size: 1024, bg: 'white' },
    ];

    for (const spec of assetSpecs) {
      const dest = path.join(assetsDir, spec.name);
      if (hasCustomLogo || forceOverwrite || !fs.existsSync(dest)) {
        await renderSquarePng(sourceIcon, dest, spec.size, spec.bg);
      }
    }
  } finally {
    if (downloadedTempPath && fs.existsSync(downloadedTempPath)) {
      fs.unlinkSync(downloadedTempPath);
    }
  }
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function syncAppNameInStringsXml() {
  const capConfigPath = path.join(rootDir, 'capacitor.config.json');
  const stringsPath = path.join(
    rootDir,
    'android',
    'app',
    'src',
    'main',
    'res',
    'values',
    'strings.xml'
  );
  if (!fs.existsSync(capConfigPath) || !fs.existsSync(stringsPath)) return;

  try {
    const capConfig = JSON.parse(fs.readFileSync(capConfigPath, 'utf8'));
    const appName = typeof capConfig.appName === 'string' ? capConfig.appName.trim() : '';
    if (!appName) return;

    const escaped = escapeXml(appName);
    let xml = fs.readFileSync(stringsPath, 'utf8');
    xml = xml.replace(
      /<string name="app_name">[\s\S]*?<\/string>/,
      `<string name="app_name">${escaped}</string>`
    );
    xml = xml.replace(
      /<string name="title_activity_main">[\s\S]*?<\/string>/,
      `<string name="title_activity_main">${escaped}</string>`
    );
    fs.writeFileSync(stringsPath, xml, 'utf8');
  } catch (err) {
    console.warn(`Unable to sync appName to strings.xml: ${err.message}`);
  }
}

function ensureAndroidPermissions() {
  const manifestPath = path.join(
    rootDir,
    'android',
    'app',
    'src',
    'main',
    'AndroidManifest.xml'
  );
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`AndroidManifest.xml not found at ${manifestPath}`);
  }

  let manifest = fs.readFileSync(manifestPath, 'utf8');
  const permissions = [
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.POST_NOTIFICATIONS',
  ];

  const missingPermissions = permissions.filter(
    (perm) => !manifest.includes(`android:name="${perm}"`)
  );

  if (missingPermissions.length > 0) {
    const permLines = missingPermissions
      .map((perm) => `    <uses-permission android:name="${perm}" />`)
      .join('\n');
    manifest = manifest.replace(
      '</manifest>',
      `${permLines}\n</manifest>`
    );
    fs.writeFileSync(manifestPath, manifest, 'utf8');
  }

  const appGradlePath = path.join(rootDir, 'android', 'app', 'build.gradle');
  if (fs.existsSync(appGradlePath)) {
    let gradle = fs.readFileSync(appGradlePath, 'utf8');
    if (!gradle.includes('dataBinding')) {
      gradle = gradle.replace(
        /android\s*\{/,
        'android {\n    buildFeatures {\n        dataBinding true\n    }'
      );
      fs.writeFileSync(appGradlePath, gradle, 'utf8');
    }
  }

  syncAppNameInStringsXml();
}

async function main() {
  await prepareCapacitorAssets();
  if (!prepareOnly) {
    ensureAndroidPermissions();
  }
  console.log('Capacitor Android assets and permissions verified.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
