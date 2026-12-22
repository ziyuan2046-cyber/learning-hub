import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';

// Stage against an exact remote revision (head, bundle-name, remote-bundle.js, index.html, sw.js).
const dir = process.argv[2];
if (!dir) throw Error('Pass the directory containing the remote shell and revision');
const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
const old = read('remote-bundle.js');
const oldName = read('bundle-name').trim();
if (oldName !== `course-${hash(old).slice(0,12)}.js`) throw Error('Base bundle hash mismatch');
const esbuild = process.env.ESBUILD_EXE || 'F:/AI/LearnSoft/English/School/node_modules/@esbuild/win32-x64/esbuild.exe';
const bundlePath = path.join(dir, 'local-bundle.js');
execFileSync(esbuild, ['assets/app.js','--bundle','--format=iife','--target=chrome100','--minify-whitespace','--charset=utf8',`--outfile=${bundlePath}`]);
const local = fs.readFileSync(bundlePath, 'utf8');
const css = fs.readFileSync('assets/styles.css', 'utf8');
const replaceOne = (s, pattern, value) => {
  if (!pattern.test(s)) throw Error(`Missing ${pattern}`);
  return s.replace(pattern, () => value);
};
const standalone = replaceOne(replaceOne(fs.readFileSync('index.html','utf8'), /<style>[\s\S]*?<\/style>/,
  `<style>${css}</style>`), /<script>[\s\S]*?<\/script>/, `<script>\n${local.replace(/<\/script/gi,'<\\/script')}</script>`);
fs.writeFileSync('index.html', standalone);
fs.writeFileSync('Guoxue-Portable.html', standalone);
fs.writeFileSync('assets/app.bundle.js', local);

// Keep the live PWA's custom study-space branding and loading shell.
const topbar = /function topbar\(\)\{[\s\S]*?(?=function topSearch\(\)\{)/;
const brandedTopbar = old.match(topbar)?.[0];
if (!brandedTopbar?.includes('study-brand-mark')) throw Error('Missing release topbar');
const bundle = replaceOne(local, topbar, brandedTopbar);
const name = `course-${hash(bundle).slice(0,12)}.js`;
const html = read('index.html');
const sw = read('sw.js');
if (!html.includes(oldName) || !sw.includes(oldName)) throw Error('Live bundle references disagree');
const marker = '/* Extra reading handbook */';
const offset = css.indexOf(marker);
if (offset < 0) throw Error('Missing handbook styles');
const htmlPatched = replaceOne(html.replaceAll(oldName, name), /<style data-extra-handbook>[\s\S]*?<\/style>/,
  `<style data-extra-handbook>\n${css.slice(offset)}</style>`);
const swPatched = replaceOne(sw.replaceAll(oldName, name), /const REV = '[^']+';/,
  `const REV = 'extra-handbook-339-${hash(bundle + css).slice(0,10)}';`);
const files = new Map(Object.entries({'index.html': htmlPatched, 'sw.js': swPatched, [`assets/${name}`]: bundle}));
for (const file of ['assets/app.js', 'assets/data.js', 'assets/recitation-progress.js', 'assets/extra-handbook.js', 'assets/styles.css', 'README.md',
  '_tools/import-extra-handbook.py', '_tools/verify-extra-handbook.cjs', '_tools/verify-recitation-progress.cjs', '_tools/stage-extra-handbook.mjs']) {
  files.set(file, fs.readFileSync(file));
}
for (const [file, text] of files) {
  const target = path.join(dir, 'preview', file);
  fs.mkdirSync(path.dirname(target), {recursive:true});
  fs.writeFileSync(target,text);
}
const writeRequest = (file, headline, files) => {
  const additions = [...files].map(([name,text]) => ({path:`chinese/guoxue/${name}`,contents:Buffer.from(text).toString('base64')}));
  const request = {query:'mutation($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid url}}}',
    variables:{input:{branch:{repositoryNameWithOwner:'ziyuan2046-cyber/learning-hub', branchName:'main'},
      expectedHeadOid:read('head').trim(), message:{headline}, fileChanges:{additions}}}};
  fs.writeFileSync(path.join(dir,file),JSON.stringify(request));
};
writeRequest('publish-site.json', 'Scope Chinese study progress by school term and unify reading cards', files);
writeRequest('publish-portable.json', 'Refresh the standalone Chinese learning page', [['Guoxue-Portable.html',standalone]]);
writeRequest('publish-bundle.json', 'Refresh the standalone Chinese learning bundle', [['assets/app.bundle.js',local]]);
fs.writeFileSync(path.join(dir,'new-bundle'),name);
console.log(name,files.size);
