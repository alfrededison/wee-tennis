// Serves the game page from the source tree on 127.0.0.1, for trying the display in a desktop
// browser without the phone:  node tests/e2e/serve-web.js [port]
// start(port, only) leaves every arcade game but `only` (and its part files, `only`-*.js) out of
// the page, for trying one apart from the rest.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '../../web');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.svg': 'image/svg+xml' };

function start(port, only) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(ROOT, rel === '/' ? 'index.html' : rel);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    if (only && file === path.join(ROOT, 'index.html')) {
      const keep = (line) => !/src="js\/games\//.test(line) || line.includes(`js/games/${only}.js`) || line.includes(`js/games/${only}-`) || line.includes('js/games/tennis.js');
      res.end(fs.readFileSync(file, 'utf8').split('\n').filter(keep).join('\n'));
      return;
    }
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port || 0, '127.0.0.1', () => resolve(server)));
}

module.exports = { start };

if (require.main === module) {
  start(Number(process.argv[2]) || 8090).then((s) => console.log(`http://127.0.0.1:${s.address().port}`));
}
