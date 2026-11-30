const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const { posix } = require('node:path');
const git = (...args) => execFileSync('git',args,{encoding:'utf8',maxBuffer:64*1024*1024});
const fail = message => { throw new Error(message); };
const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
const tag = event.release?.tag_name;
if (process.env.GITHUB_EVENT_NAME !== 'release' || event.action !== 'published' || event.release?.draft || !tag) fail('Expected published release');
if (process.env.GITHUB_REF !== 'refs/tags/'+tag) fail('Release tag does not match ref');
const commit = git('rev-parse','--verify','refs/tags/'+tag+'^{commit}').trim();
if (commit !== git('rev-parse','HEAD').trim() || commit !== process.env.GITHUB_SHA) fail('Release commit mismatch');
if (!git('rev-list','--first-parent','refs/remotes/origin/main').split(/\r?\n/).includes(commit)) fail('Tag must point to a commit on main first-parent history');
let parent;
try { parent = git('rev-parse',commit+'^1').trim(); } catch {}
const changes = (parent ? git('diff','--no-renames','--name-only','-z',parent,commit,'--') : git('diff-tree','--root','--no-commit-id','--no-renames','--name-only','-r','-z',commit)).split('\0').filter(Boolean);
const paths = JSON.parse(fs.readFileSync('.github/release-paths.json','utf8'));
const requiredService = process.argv[2];
if (requiredService && !Object.hasOwn(paths, requiredService)) fail('Unknown required release service');
for (const [service,rules] of Object.entries(paths)) {
  if (!/^[a-z][a-z0-9_]*$/.test(service) || !Array.isArray(rules)) fail('Invalid service mapping');
  const affected = changes.some(path => rules.some(rule => posix.matchesGlob(path, rule)));
  if (service === requiredService && !affected) fail('Tagged commit does not affect required service: '+service);
  fs.appendFileSync(process.env.GITHUB_OUTPUT,service+'='+affected+'\n');
  console.log(service+': '+affected);
}
