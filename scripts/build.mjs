import {mkdir, cp, readFile, writeFile, readdir, rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createReleaseBuildId} from './release-build-id.mjs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {compile,optimize} from '@tailwindcss/node';
import {Scanner} from '@tailwindcss/oxide';
const root=fileURLToPath(new URL('..',import.meta.url));
process.chdir(root);
const packageJson=JSON.parse(await readFile('package.json','utf8'));
const appVersion=String(packageJson.version||'dev');
execFileSync(process.execPath,['scripts/build-vendor.mjs'],{stdio:'inherit'});
await rm('dist',{recursive:true,force:true});
await mkdir('dist/assets',{recursive:true});
// The one-shot compiler needs no file watcher or its transitive dependencies.
const cssCompiler=await compile(await readFile('styles/tailwind.css','utf8'),{base:path.join(root,'styles'),onDependency(){}});
const cssScanner=new Scanner({sources:cssCompiler.sources});
await writeFile('dist/assets/tailwind.css',optimize(cssCompiler.build(cssScanner.scan()),{minify:true}).code);
const entries=['settings-search.js','history-compare.js','entry-comparison.js','energy.js','rent.js','receipt.js','meter-scan.js','notifications.js','family-ui.js','guides','robots.txt','sitemap.xml','index.html','demo.html','demo.js','onboarding-ui.js','monthly-summary.js','landing.html','admin.html','admin-panel.js','privacy.html','app.js','recovery.js','analytics.js','data-model.js','export-tools.js','record-card.js','account-tools.js','meter-readings.js','meter-replacement-ui.js','operational-backup.js','ui-dialogs.js','ai-chat.js','analytics-workspace.js','year-report-image.js','sync-queue.js','data-store.js','addresses.js','service-archive.js','reminders.js','monthly-tasks.js','providers.js','provider-mail-ui.js','consumption-insights.js','pwa-updates.js','push-client.js','manifest.json','icon.png','icon-192.png','icon-512.png','badge-96.png','og-image.png','styles','vendor'];
for(const entry of entries)await cp(entry,path.join('dist',entry),{recursive:true});
const builtIndexPath=path.join('dist','index.html');
let builtIndex=await readFile(builtIndexPath,'utf8');
builtIndex=builtIndex.replace('<meta name="app-version" content="dev">',`<meta name="app-version" content="${appVersion}">`).replace('<span id="appVersion">dev</span>',`<span id="appVersion">${appVersion}</span>`);
await writeFile(builtIndexPath,builtIndex);
const builtAdminPath=path.join('dist','admin.html');
let builtAdmin=await readFile(builtAdminPath,'utf8');
builtAdmin=builtAdmin.replace('<meta name="app-version" content="dev">',`<meta name="app-version" content="${appVersion}">`);
await writeFile(builtAdminPath,builtAdmin);
async function files(dir){const result=[];for(const entry of await readdir(dir,{withFileTypes:true})){const name=path.join(dir,entry.name);if(entry.isDirectory())result.push(...await files(name));else result.push(name);}return result;}
if(process.env.RECEIPT_TEXT_ONLY!=='1')await import('./build-receipt.mjs');
await import('./public-preview.mjs');
const assets=(await files('dist')).filter(p=>!p.endsWith('admin.html')&&!p.endsWith('landing.html')).sort();
const optionalOfflinePatterns=[/\/receipt-engine\//,/\/guides\//,/\/(?:robots\.txt|sitemap\.xml)$/,/\/styles\/(?:public|launch)\.css$/,/\/demo(?:\.html|\.js)$/,/\/vendor\/jspdf\//,/\/vendor\/fonts\/Roboto-Regular\.ttf$/,/\/vendor\/fontawesome\/webfonts\/.*\.ttf$/,/\/vendor\/fontawesome\/webfonts\/fa-(?:regular|v4compatibility).*\.woff2$/,/\/og-image\.png$/,/\/icon\.png$/,/\/styles\/(?:app-shell|design-tokens|quiet-ui|theme|tailwind)\.css$/];
const offlineAssets=assets.filter(file=>!optionalOfflinePatterns.some(pattern=>pattern.test(file)));
// Cached HTML retains its response headers. Deployment policy changes must
// therefore produce a new SW cache even when the application assets are unchanged.
const buildId=createReleaseBuildId(await readFile('sw.js'),await readFile('vercel.json'),await Promise.all(assets.map(file=>readFile(file))));
for(const file of ['dist/index.html','dist/admin.html']){const html=await readFile(file,'utf8');await writeFile(file,html.replace('</head>',`<meta name="app-build" content="${buildId}"></head>`));}
let worker=await readFile('sw.js','utf8');
worker=worker.replace(/const CACHE_NAME = .*;/,`const CACHE_NAME = 'komunalka-${buildId}';`).replace(/const PRECACHE_URLS = .*;/,`const PRECACHE_URLS = ${JSON.stringify(offlineAssets.map(p=>'./'+p.slice(5)))};`);
await writeFile('dist/sw.js',worker);
console.log(`Built ${assets.length} assets; ${offlineAssets.length} required offline (${appVersion}, ${buildId})`);
