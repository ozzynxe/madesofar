import http from "node:http";
import { unlinkSync } from "node:fs";

export function call(socketPath, url, timeout = 20000) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath,
        path: "/",
        method: "POST",
        agent: false,
        signal: AbortSignal.timeout(timeout),
      },
      (res) => {
        const chunks = [];
        let n = 0;
        res.on("error", reject);
        res.on("data", (c) => {
          if ((n += c.length) > 6e6) res.destroy(Error());
          else chunks.push(c);
        });
        res.on("end", () => {
          try {
            if (res.statusCode !== 200) throw Error("Bridge unavailable");
            const v = JSON.parse(Buffer.concat(chunks));
            if (v.body) v.body = Buffer.from(v.body, "base64");
            resolve(v);
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("error", reject);
    req.end(url);
  });
}

export function listen(socket, fn) {
  try {
    unlinkSync(socket);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  http
    .createServer(async (req, res) => {
      try {
        let url = "";
        for await (const c of req) {
          url += c;
          if (url.length > 4096) throw Error();
        }
        const value = await fn(url);
        if (value.body) value.body = value.body.toString("base64");
        res.end(JSON.stringify(value));
      } catch {
        res.writeHead(422);
        res.end();
      }
    })
    .listen(socket);
}
