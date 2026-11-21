import { createServer, IncomingHttpHeaders, Server } from 'node:http';
import { AddressInfo } from 'node:net';

/** Church Admin's coreEvents function, played by a local server. */
export class FakeChurchAdmin {
  readonly received: { headers: IncomingHttpHeaders; body: string }[] = [];
  statuses: number[] = [];
  private server!: Server;
  url = '';

  async start() {
    this.server = createServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        this.received.push({ headers: req.headers, body });
        res.statusCode = this.statuses.shift() ?? 200;
        res.end('{}');
      });
    });
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/coreEvents`;
  }

  stop() {
    return new Promise<void>((r) => this.server.close(() => r()));
  }

  /** The envelopes received, parsed. */
  envelopes(): { id: string; type: string; data: Record<string, unknown> }[] {
    return this.received.map(
      (r) => JSON.parse(r.body) as { id: string; type: string; data: Record<string, unknown> },
    );
  }
}
