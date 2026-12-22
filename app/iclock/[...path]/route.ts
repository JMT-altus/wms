import { DEVICE_TIMEZONE, findDevice, ingestAttlog, parseAttlog } from "@/lib/biometric/service";

/**
 * The attendance machine's side of ADMS push. It can't log in, so these paths
 * skip the auth middleware and the registered serial number is the credential.
 * Any non-200 answer makes the machine keep its punches and send them again.
 */
const MAX_BYTES = 256 * 1024;
const MAX_LINES = 2000;

type Ctx = { params: Promise<{ path: string[] }> };

const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain" } });

// Check-in ("any work for me?") and the start-up handshake. No commands are sent.
export async function GET() {
  return text("OK");
}

export async function POST(request: Request, { params }: Ctx) {
  // Matched by prefix: firmware calls "cdata" or "cdata.aspx".
  const endpoint = ((await params).path[0] ?? "").toLowerCase();
  if (!/^(cdata|querydata|devicecmd)/.test(endpoint)) return text("OK");

  const url = new URL(request.url);
  const serial = url.searchParams.get("SN")?.trim();
  if (!serial) return text("DEVICE_SERIAL_REQUIRED", 400);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return text("TOO_LARGE", 413);

  try {
    const device = await findDevice(serial);
    if (!device) {
      console.warn(`biometric: refused unregistered serial ${JSON.stringify(serial.slice(0, 40))}`);
      return text("DEVICE_NOT_REGISTERED", 403);
    }
    const table = (url.searchParams.get("table") ?? "").toUpperCase();
    if (!endpoint.startsWith("cdata") || table !== "ATTLOG") return text("OK");

    const body = await request.text();
    if (body.length > MAX_BYTES) return text("TOO_LARGE", 413);
    const { punches, unreadable } = parseAttlog(body, DEVICE_TIMEZONE);
    if (punches.length + unreadable > MAX_LINES) return text("TOO_MANY_PUNCHES", 413);

    const counts = await ingestAttlog(device.id, punches);
    console.log(`biometric ${device.serialNumber}: received ${punches.length}, unreadable ${unreadable}, ${JSON.stringify(counts)}`);
    return text("OK");
  } catch (err) {
    console.error("biometric push failed", err);
    return text("DB_ERROR", 500);
  }
}
