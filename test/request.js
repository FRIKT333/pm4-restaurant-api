import { once } from 'node:events';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Duplex } from 'node:stream';

export async function request(app, method, path, { body, token, rawBody, contentType } = {}) {
  const chunks = [];
  const socket = new Duplex({
    read() {},
    write(chunk, encoding, callback) {
      chunks.push(chunk);
      callback();
    },
  });
  const req = new IncomingMessage(socket);
  const response = new ServerResponse(req);
  req.method = method;
  req.url = path;
  req.httpVersion = '1.1';
  req.httpVersionMajor = 1;
  req.httpVersionMinor = 1;
  req.headers = {};

  if (token) {
    req.headers.authorization = 'Bearer ' + token;
  }
  const encoded = rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
  if (encoded !== undefined) {
    req.headers['content-type'] = contentType ?? 'application/json';
    req.headers['content-length'] = String(Buffer.byteLength(encoded));
  }
  req._read = function readBody() {
    if (encoded !== undefined) this.push(Buffer.from(encoded));
    this.complete = true;
    this.push(null);
  };

  response.assignSocket(socket);
  const done = once(response, 'finish', { signal: AbortSignal.timeout(5000) });
  app(req, response);
  await done;

  const raw = Buffer.concat(chunks).toString('utf8');
  const json = raw.slice(raw.indexOf('\r\n\r\n') + 4);
  return { status: response.statusCode, body: JSON.parse(json), headers: response.getHeaders() };
}
