import { createServer, type Server } from 'node:http';

export interface MockServer {
  url: string;
  close: () => Promise<void>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function setCommonHeaders(res: import('node:http').ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
}

export async function startMockServer(): Promise<MockServer> {
  const server: Server = createServer(async (req, res) => {
    setCommonHeaders(res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (req.method === 'GET' && url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          object: 'list',
          data: [{ id: 'Hy-MT3-1.8B', object: 'model' }],
        }),
      );
      return;
    }

    if (req.method === 'GET' && url.pathname === '/page') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Hy Translate test page</title>
<style>body{font-family:system-ui;max-width:720px;margin:40px auto;line-height:1.6}header{border-bottom:1px solid #ddd}</style>
</head>
<body>
  <header><h1>Hello world</h1></header>
  <main>
    <p>Click <a href="#here">here</a> to continue.</p>
    <ul><li>First item</li><li>Second item</li></ul>
    <p style="display:none">Hidden text should stay untranslated.</p>
    <pre><code>const x = 1;</code></pre>
    <div id="dynamic"></div>
  </main>
</body>
</html>`);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      let body: {
        stream?: boolean;
        messages?: Array<{ role?: string; content?: string }>;
      } = {};
      try {
        body = JSON.parse(raw) as typeof body;
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'invalid JSON' } }));
        return;
      }

      const prompt = body.messages?.map((message) => message.content ?? '').join('\n\n') ?? '';
      const parts = prompt.split('\n\n');
      const source = (parts[parts.length - 1] ?? prompt).trim();
      const translation = `[ES] ${source}`;

      if (!body.stream) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'mock',
            object: 'chat.completion',
            model: 'Hy-MT3-1.8B',
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: translation },
                finish_reason: 'stop',
              },
            ],
          }),
        );
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.flushHeaders?.();

      const pieces: string[] = [];
      for (let index = 0; index < translation.length; index += 4) {
        pieces.push(translation.slice(index, index + 4));
      }
      for (const piece of pieces) {
        res.write(
          `data: ${JSON.stringify({
            id: 'mock',
            object: 'chat.completion.chunk',
            created: Date.now(),
            model: 'Hy-MT3-1.8B',
            choices: [
              {
                index: 0,
                delta: { content: piece },
                finish_reason: null,
              },
            ],
          })}\n\n`,
        );
        await sleep(5);
      }
      res.write(
        `data: ${JSON.stringify({
          id: 'mock',
          object: 'chat.completion.chunk',
          created: Date.now(),
          model: 'Hy-MT3-1.8B',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        })}\n\n`,
      );
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'not found' } }));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Mock server did not bind a port');
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
