import { createApp } from './app.js';

try {
  process.loadEnvFile(new URL('../.env', import.meta.url));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const host = (process.env.HOST ?? '127.0.0.1').trim();
const portValue = process.env.PORT ?? '3000';
const port = Number(portValue);

if (!host) throw new Error('HOST must not be empty.');
if (!/^\d+$/.test(portValue) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}

const server = createApp().listen(port, host);

server.once('listening', () => {
  console.log(JSON.stringify({ event: 'api.listening', host, port }));
});

server.once('error', (error) => {
  console.error(JSON.stringify({ event: 'api.listen_error', code: error.code, host, port }));
  process.exitCode = 1;
});
