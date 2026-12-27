// No extension code is run. Print file locations, never argument values or URLs.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, relative, extname } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const ts = createRequire(resolve(process.argv[2] || '../clients', 'package.json'))('typescript');
const files = new Set();
function add(file) {
  if (!statSync(file).isDirectory()) return files.add(file);
  for (const name of readdirSync(file)) add(resolve(file, name));
}
for (const entry of readFileSync(resolve(root, 'package-files.txt'), 'utf8').trim().split(/\r?\n/)) add(resolve(root, entry));
const counts = {}, hits = new Map();
const network = new Set(['fetch','XMLHttpRequest','EventSource','WebSocket','WebTransport','RTCPeerConnection',
  'sendBeacon','importScripts','WebSocketStream','Worker','SharedWorker','Image','EventSourcePolyfill',
  'open','connectNative','sendNativeMessage','download','prefetch','preconnect','vaultFetch','sdkFetch','post','api',
  'sdkOperation','sdkPasswordPrelogin','get_password_prelogin','soft_delete','delete',
  'upload_send_file','renew_file_upload_url']);
const navigation = /(?:tabs|windows|downloads)\.(?:create|update|download)$|location\.(?:assign|replace)$|^window\.open$/;
for (const path of files) {
  const file = relative(root, path).replaceAll('\\','/'), extension = extname(path);
  counts[extension] = 1 + (counts[extension] ?? 0);
  function report(name, line) {
    if (!hits.has(name)) hits.set(name, []);
    hits.get(name).push(file + ':' + line);
  }
  if (extension === '.wasm') {
    console.log(file, 'WASM imports', WebAssembly.Module.imports(new WebAssembly.Module(readFileSync(path))).length);
  }
  if (!['.js','.svg','.html','.css','.json'].includes(extension)) continue;
  const source = readFileSync(path, 'utf8');
  if (extension !== '.js') {
    for (const [i,line] of source.split(/\r?\n/).entries()) {
      if (/(?:\b(?:src|href|action)\s*=|url\(|@import|["']homepage_url["']\s*:)\s*["']?(?:https?:)?\/\//i.test(line)) report('asset or homepage', i + 1);
    }
    continue;
  }
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  if (tree.parseDiagnostics.length) throw Error('Parse error: ' + file);
  function visit(node) {
    const line = () => tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const fn = node.expression;
      const name = ts.isIdentifier(fn) ? fn.text : ts.isPropertyAccessExpression(fn) ? fn.name.text :
        ts.isElementAccessExpression(fn) && ts.isStringLiteralLike(fn.argumentExpression) ? fn.argumentExpression.text : '';
      if (network.has(name) && (name !== 'delete' || fn.getText(tree).includes('sends.'))) report(name, line());
      if (['create','update','assign','replace','open','download'].includes(name) && navigation.test(fn.getText(tree))) report('navigation', line());
      if (fn.kind === ts.SyntaxKind.ImportKeyword && !/^\s*['"]\.\.?\//.test(node.arguments[0].getText(tree))) report('check import', line());
    }
    if (ts.isPropertyAssignment(node) && ['href','src','action'].includes(node.name.getText(tree))) report('link', line());
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(node.left) && ['src','href','action','location'].includes(node.left.name.text)) report('assign link', line());
    ts.forEachChild(node, visit);
  }
  visit(tree);
}
console.log('Files', files.size, counts);
for (const [name, locations] of hits) console.log(name, locations.length, locations.join(' '));
