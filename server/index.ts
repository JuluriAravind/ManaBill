import app from './app.js';
import http from 'node:http';
import { attachRealtimeStreaming } from './stream.js';

const PORT = Number(process.env.PORT ?? 3000);
const server = http.createServer(app);
attachRealtimeStreaming(server);

server.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`ManaBill listening on http://localhost:${PORT}`);
});
