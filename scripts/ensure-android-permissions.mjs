import fs from 'fs';
import path from 'path';

const rootDir = process.cwd();
const prepareOnly = process.argv.includes('--prepare-assets');

function prepareCapacitorAssets() {
  const assetsDir = path.join(rootDir, 'assets');
  const logoSrc = path.join(
    rootDir,
    'public',
    'assets',
    'aistudio',
    'webstack-logo_e36329d4.png'
  );
  const pwaIconSrc = path.join(rootDir, 'public', 'pwa-512x512.png');
  const sourceIcon = fs.existsSync(logoSrc) ? logoSrc : pwaIconSrc;

  if (!fs.existsSync(sourceIcon)) {
    throw new Error('Missing WebStack logo source image for Capacitor assets.');
  }

  fs.mkdirSync(assetsDir, { recursive: true });
  for (const targetName of ['icon-only.png', 'icon-foreground.png', 'splash.png']) {
    const dest = path.join(assetsDir, targetName);
    if (!fs.existsSync(dest)) {
      fs.copyFileSync(sourceIcon, dest);
    }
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
}

prepareCapacitorAssets();
if (!prepareOnly) {
  ensureAndroidPermissions();
}
console.log('Capacitor Android assets and permissions verified.');
