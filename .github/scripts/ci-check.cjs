const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const git = (...args) => execFileSync('git', args, {encoding:'utf8', maxBuffer: 64 * 1024 * 1024});
const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
const base = event.pull_request?.base?.sha || event.before;
const head = git('rev-parse','HEAD').trim();
let diffBase;
if (/^[0-9a-f]{40}$/.test(base || '') && !/^0+$/.test(base)) {
  try { diffBase = git('merge-base',base,head).trim(); } catch {}
}
if (!diffBase) {
  try { diffBase = git('rev-parse','HEAD^').trim(); } catch { diffBase = execFileSync('git',['hash-object','-t','tree','--stdin'],{input:'',encoding:'utf8'}).trim(); }
}
execFileSync('git',['diff','--check',diffBase,head,'--','.',':(exclude,glob)**/*.md'],{stdio:'inherit'});
execFileSync('git',['-c','core.whitespace=-blank-at-eol','diff','--check',diffBase,head,'--',':(glob)**/*.md'],{stdio:'inherit'});
for (const file of git('ls-files','-z').split('\0').filter(Boolean)) {
  if (/(^|\/)(package\.json|package-lock\.json|vercel\.json|release-paths\.json)$/.test(file) && fs.existsSync(file)) {
    JSON.parse(fs.readFileSync(file,'utf8'));
  }
}
console.log('Whitespace and JSON checks passed.');
