// Prints every request the machine makes. Saves nothing. Run: node scripts/biometric-receiver.mjs
// On the machine: Domain Name OFF, this computer's IP, port 8080, HTTPS OFF.
import http from "node:http";

http
  .createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      console.log(new Date().toISOString(), req.method, req.url);
      if (body) console.log(body);
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("OK");
    });
  })
  .listen(8080, "0.0.0.0", () => console.log("listening on 8080"));
