/** unit: BIND-lite parser + record normalization (docs/PLAN.md §5). */

import { describe, it, expect } from "vitest";
import { parseBindLite, normalizeName, validateRecordContent } from "../src/modules/dns/service";

describe("BIND-lite parser", () => {
  it("parses both wire forms and normalizes names to FQDN", () => {
    const { records, errors } = parseBindLite(
      `@ 3600 IN A 1.2.3.4
www CNAME example.org
@ MX mail.example.org 10
; comment

TXT @ "v=spf1 -all"`,
      "example.org",
    );
    expect(errors).toEqual([]);
    expect(records.length).toBe(4);
    expect(records[0]).toMatchObject({ type: "A", name: "example.org", content: "1.2.3.4", ttl: 3600 });
    expect(records[1]).toMatchObject({ type: "CNAME", name: "www.example.org" });
    expect(records[2]).toMatchObject({ type: "MX", priority: 10 });
    expect(records[3]).toMatchObject({ type: "TXT", content: '"v=spf1 -all"' });
  });

  it("reports per-line errors with line numbers", () => {
    const { records, errors } = parseBindLite("A 1.2.3.4\nBOGUS foo\nAAAA not-an-ip", "example.org");
    expect(errors.length).toBe(3);
    expect(errors.map((e) => e.line)).toEqual([1, 2, 3]);
    expect(records.length).toBe(0);
  });

  it("normalizes apex aliases and rejects bad content", () => {
    expect(normalizeName("@", "example.org")).toBe("example.org");
    expect(normalizeName("example.org.", "example.org")).toBe("example.org");
    expect(normalizeName("sub", "example.org")).toBe("sub.example.org");
    expect(() => validateRecordContent("A", "999.1.1.1")).toThrowError(/octet/);
    expect(() => validateRecordContent("AAAA", "zzzz")).toThrowError(/invalid AAAA/);
  });
});
