const fs = require('fs');
const readline = require('readline');

const log = process.env.FAKE_CODEX_LOG;
const record = (line) => log && fs.appendFileSync(log, line + '\n');

record(`start ${process.argv.slice(2).join(' ')}`);

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const msg = JSON.parse(line);
  record(msg.method);
  const reply = (body) => process.stdout.write(JSON.stringify({ id: msg.id, ...body }) + '\n');
  if (msg.method === 'initialize') return setTimeout(() => reply({ result: { ok: true } }), 50);
  if (msg.method === 'echo') return reply({ result: msg.params });
  if (msg.method === 'fail') return reply({ error: { message: 'nope' } });
  if (msg.method === 'failRaw') return reply({ error: { code: 7 } });
  if (msg.method === 'noise') {
    process.stdout.write('not json\n');
    process.stdout.write(JSON.stringify({ method: 'notification' }) + '\n');
    process.stdout.write(JSON.stringify({ id: 999, result: 'stray' }) + '\n');
    return reply({ result: 'after noise' });
  }
  if (msg.method === 'exit') return process.exit(3);
});
