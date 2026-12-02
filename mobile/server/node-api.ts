import type { RequestListener } from "node:http";
import { Readable } from "node:stream";
import { createMobileHandler, type MobileApiConfig } from "./api";

export function createMobileApi(config: MobileApiConfig): RequestListener {
  const handle = createMobileHandler(config);
  return (request, response) => {
    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers)) {
      if (Array.isArray(value)) for (const part of value) headers.append(key, part);
      else if (value !== undefined) headers.set(key, value);
    }
    const init: RequestInit & { duplex?: "half" } = { method: request.method, headers };
    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = Readable.toWeb(request, {
        strategy: { highWaterMark: request.readableHighWaterMark, size: (value: Buffer) => value.byteLength },
      }) as ReadableStream<Uint8Array>;
      init.duplex = "half";
    }
    void handle(new Request(new URL(request.url ?? "/", "http://localhost"), init)).then(async result => {
      request.resume();
      response.writeHead(result.status, Object.fromEntries(result.headers));
      response.end(result.body ? Buffer.from(await result.arrayBuffer()) : undefined);
    }).catch(() => response.destroy());
  };
}
