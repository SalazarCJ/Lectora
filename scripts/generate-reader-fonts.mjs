// Genera un módulo TS con OpenDyslexic (woff2, latin, regular) en base64 para inyectarlo
// como @font-face en el WebView del EPUB. Ejecutar tras actualizar @fontsource/opendyslexic:
//   node scripts/generate-reader-fonts.mjs
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

const pkg = 'node_modules/@fontsource/opendyslexic';
const b64 = readFileSync(`${pkg}/files/opendyslexic-latin-400-normal.woff2`).toString('base64');
writeFileSync(
  'src/features/reader/assets/opendyslexic.generated.ts',
  `// Generado por scripts/generate-reader-fonts.mjs. No editar a mano.\n` +
    `// OpenDyslexic © Abbie Gonzalez, SIL Open Font License 1.1 (ver OpenDyslexic-LICENSE.txt)\n` +
    `export const OPENDYSLEXIC_WOFF2_BASE64 =\n  '${b64}';\n`,
);
copyFileSync(`${pkg}/LICENSE`, 'src/features/reader/assets/OpenDyslexic-LICENSE.txt');
console.log(`ok: ${Math.round(b64.length / 1024)} KB base64`);
