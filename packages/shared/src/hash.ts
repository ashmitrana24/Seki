import { createHash } from "node:crypto";
import { canonicalJson } from "./canonical-json.js";

/** Lower-case hex SHA-256 of a UTF-8 string. */
export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/** SHA-256 of the canonical JSON form of a value. Equal values give equal hashes. */
export function hashCanonical(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}
