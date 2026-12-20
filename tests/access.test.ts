import { describe, it, expect } from "vitest";
import {
  createInput,
  mayCreate,
  roles,
  stage,
  trustedWrite,
  type Artwork,
  type Version,
} from "../src/lib/access";
const id = "95d30eb8-1eb7-4cf5-b620-ff734c551737";
describe("workspace permissions", () => {
  it("reserves creation for the designer", () => {
    expect(
      roles.filter((role) => mayCreate({ id, role, display_name: "Test" })),
    ).toEqual(["DESIGNER"]);
  });
  it("does not trust a role, actor or status in the form", () => {
    const good = { title: "  Proof  ", productId: id };
    expect(createInput.parse(good).title).toBe("Proof");
    for (const k of ["role", "created_by", "status"])
      expect(createInput.safeParse({ ...good, [k]: "DESIGNER" }).success).toBe(
        false,
      );
  });
  it("checks the product and title", () => {
    expect(createInput.safeParse({ title: "  ", productId: id }).success).toBe(
      false,
    );
    expect(
      createInput.safeParse({ title: "Pack", productId: "unknown" }).success,
    ).toBe(false);
  });
  it("accepts same site JSON from localhost and HTTPS", () => {
    expect(
      trustedWrite(
        "http://localhost:3000",
        "localhost:3000",
        "application/json",
      ),
    ).toBe(true);
    expect(
      trustedWrite(
        "https://example.com",
        "example.com",
        "application/json; charset=utf-8",
      ),
    ).toBe(true);
  });
  it("rejects missing or mismatched origins and simple forms", () => {
    expect(trustedWrite(null, "example.com", "application/json")).toBe(false);
    expect(
      trustedWrite("https://other.example", "example.com", "application/json"),
    ).toBe(false);
    expect(
      trustedWrite("https://example.com", "example.com", "text/plain"),
    ).toBe(false);
  });
  it("does not imply a draft has an uploaded file", () => {
    expect(stage({ artwork_versions: [] } as unknown as Artwork)).toMatchObject(
      { status: "DRAFT", owner: "DESIGNER" },
    );
  });
  it("shows v1 as printable while v2 awaits brand", () => {
    const prev = {
      status: "READY_TO_PRINT",
      version_number: 1,
      approval_events: [],
    } as unknown as Version;
    const rev = {
      status: "IN_REVIEW",
      version_number: 2,
      approval_events: [{ action: "APPROVED" }],
    } as Version;
    const current = stage({ artwork_versions: [prev, rev] } as Artwork);
    expect(current.latest).toBe(rev);
    expect(current.printable).toBe(prev);
    expect(current.owner).toBe("BRAND_MANAGER");
  });
});
