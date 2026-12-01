import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const rootDir = process.cwd();
const rulesPath = path.join(rootDir, "firestore.rules");
const blueprintPath = path.join(rootDir, "firebase-blueprint.json");

describe("Firestore security rules & blueprint integrity", () => {
  const rules = fs.readFileSync(rulesPath, "utf8");
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, "utf8")) as {
    entities: Record<
      string,
      { required?: string[]; properties: Record<string, { maxLength?: number }> }
    >;
    firestore: Record<string, { schema: { $ref: string } }>;
  };

  it("uses rules_version 2 and a default-deny catch-all rule", () => {
    expect(rules).toContain("rules_version = '2';");
    expect(rules).toMatch(/match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
  });

  it("enforces path ID hardening, verified email checks, and server timestamps", () => {
    expect(rules).toContain("function isValidId(id)");
    expect(rules).toContain("request.auth.token.email_verified == true");
    expect(rules).toContain("incoming().createdAt == request.time");
    expect(rules).toContain("incoming().updatedAt == request.time");
  });

  it("protects every collection declared in firebase-blueprint.json", () => {
    expect(Object.keys(blueprint.firestore)).toEqual([
      "/users/{userId}",
      "/staff_bookmarks/{bookmarkId}",
      "/admins/{adminId}",
      "/test/connection",
    ]);
    for (const collectionName of [
      "users/{userId}",
      "staff_bookmarks/{bookmarkId}",
      "admins/{adminId}",
      "test/connection",
    ]) {
      expect(rules).toContain(`match /${collectionName}`);
    }
  });

  it("enforces Dirty Dozen invariants (no client admin write, strict hasOnly keys, list ownership, terminal lock)", () => {
    expect(rules).toMatch(
      /match \/admins\/\{adminId\}[\s\S]*allow list, create, update, delete: if false;/,
    );
    expect(rules).toContain(
      "data.keys().hasOnly(['uid', 'email', 'displayName', 'createdAt', 'updatedAt'])",
    );
    expect(rules).toContain("resource.data.ownerId == request.auth.uid");
    expect(rules).toContain("existing().status != 'archived'");
    expect(rules).toContain("data.note.size() <= 500");
  });
});
