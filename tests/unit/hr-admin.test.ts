import { describe, expect, it } from "vitest";
import { crc32, safeName, uniqueName, zipStore } from "@/lib/hr/admin/zip";
import { toCsv } from "@/lib/hr/admin/csv";
import { nextAssetCode } from "@/lib/hr/admin/assets";
import { dataLines, describeKind, linesToText } from "@/lib/hr/admin/forms";

const text = (s: string) => new TextEncoder().encode(s);

describe("zipStore", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(text("123456789"))).toBe(0xcbf43926);
  });

  it("writes stored entries a reader can walk from the end record", () => {
    const zip = Buffer.from(zipStore([{ name: "a/one.txt", data: text("hello") }, { name: "a/दो.txt", data: text("") }]));
    const end = zip.length - 22;
    expect(zip.readUInt32LE(end)).toBe(0x06054b50);
    expect(zip.readUInt16LE(end + 10)).toBe(2);
    let at = zip.readUInt32LE(end + 16);
    const found: [string, string][] = [];
    for (let i = 0; i < 2; i++) {
      expect(zip.readUInt32LE(at)).toBe(0x02014b50);
      const size = zip.readUInt32LE(at + 24);
      const nameLength = zip.readUInt16LE(at + 28);
      const local = zip.readUInt32LE(at + 42);
      expect(zip.readUInt32LE(local)).toBe(0x04034b50);
      const start = local + 30 + zip.readUInt16LE(local + 26);
      const data = zip.subarray(start, start + size);
      expect(zip.readUInt32LE(at + 16)).toBe(crc32(data));
      found.push([zip.subarray(at + 46, at + 46 + nameLength).toString("utf8"), data.toString("utf8")]);
      at += 46 + nameLength;
    }
    expect(at).toBe(end);
    expect(found).toEqual([["a/one.txt", "hello"], ["a/दो.txt", ""]]);
  });

  it("keeps names inside their folder and unique", () => {
    expect(safeName("../../etc/passwd")).not.toMatch(/[\\/]|^\./);
    const used = new Set<string>();
    expect(uniqueName("f/a.pdf", used)).toBe("f/a.pdf");
    expect(uniqueName("f/a.pdf", used)).toBe("f/a (2).pdf");
  });
});

describe("HR admin helpers", () => {
  it("escapes CSV cells and defuses formulas", () => {
    expect(toCsv([['a,"b"', "=1+1", "+91 98765 43210"]])).toBe(`"a,""b""",'=1+1,+91 98765 43210`);
  });

  it("numbers asset codes per prefix after the highest used", () => {
    expect(nextAssetCode("Laptop", [])).toBe("LAP-0001");
    expect(nextAssetCode("Laptop", ["LAP-0002", "LAP-0009", "MON-0040"])).toBe("LAP-0010");
  });

  it("names forms and letters and renders answers as lines", () => {
    expect(describeKind("letter:ffs")).toEqual({ form: "FFS", section: "Exit" });
    expect(describeKind("exit_interview").section).toBe("Exit");
    const lines = dataLines({ first_name: "Asha", photo: "file-1", empty: "", emergency: [{ name: "Ravi" }] }, new Map([["file-1", "me.png"]]), new Map([["first_name", "First Name"]]));
    expect(linesToText(lines)).toBe("First Name: Asha\nPhoto: me.png\nEmergency 1:\n  Name: Ravi");
    expect(linesToText(dataLines({ text: "Dear Asha", values: { a: "b" } }))).toBe("Dear Asha");
  });
});
