import { Ajv, type ValidateFunction } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";

// ajv-formats ships CJS; under NodeNext its default import is the module object.
const addFormats = addFormatsModule as unknown as <T extends Ajv | Ajv2020>(ajv: T) => T;

// Never mutate or coerce the agent's arguments: what is validated is what gets forwarded.
const options = {
  strict: false,
  allErrors: false,
  coerceTypes: false,
  useDefaults: false,
} as const;
const draft7 = addFormats(new Ajv(options));
const draft2020 = addFormats(new Ajv2020(options));

export type ArgumentCheck = { ok: true } | { ok: false; error: string };

export interface ArgumentLimits {
  maxArgumentBytes: number;
  maxArgumentDepth: number;
}

/**
 * Size and nesting caps, checked before anything else touches the arguments. Masking,
 * canonical JSON and schema validation all walk the value recursively, so a huge or very
 * deep value must be refused first. The depth walk itself is iterative, so it cannot
 * overflow the stack on the input it exists to reject.
 */
export function checkArgumentLimits(args: unknown, limits: ArgumentLimits): ArgumentCheck {
  const stack: [unknown, number][] = [[args, 0]];
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    const [value, depth] = item;
    if (value === null || typeof value !== "object") continue;
    if (depth >= limits.maxArgumentDepth) {
      return { ok: false, error: `arguments are nested deeper than ${limits.maxArgumentDepth}` };
    }
    for (const child of Object.values(value)) stack.push([child, depth + 1]);
  }
  const bytes = Buffer.byteLength(JSON.stringify(args ?? {}), "utf8");
  if (bytes > limits.maxArgumentBytes) {
    return {
      ok: false,
      error: `arguments are ${bytes} bytes, above the ${limits.maxArgumentBytes} limit`,
    };
  }
  return { ok: true };
}

/**
 * FR5: validate arguments against the tool's own JSON schema, with unexpected fields
 * rejected even if the schema forgot to say so. Validators are cached per definition hash,
 * so a changed (re-approved) schema gets a fresh validator.
 */
export class ArgumentValidator {
  private readonly cache = new Map<string, ValidateFunction | Error>();

  check(definitionHash: string, schema: unknown, args: unknown): ArgumentCheck {
    let validate = this.cache.get(definitionHash);
    if (validate === undefined) {
      validate = compile(schema);
      this.cache.set(definitionHash, validate);
    }
    if (validate instanceof Error) {
      // An upstream schema we cannot compile means we cannot check arguments: fail closed.
      return { ok: false, error: `tool input schema is invalid: ${validate.message}` };
    }
    if (validate(args)) return { ok: true };
    const first = validate.errors?.[0];
    const where = first?.instancePath === "" ? "arguments" : (first?.instancePath ?? "arguments");
    const extra = (first?.params as { additionalProperty?: string } | undefined)
      ?.additionalProperty;
    // Field names only, never values: the error goes back to the agent and into logs.
    return {
      ok: false,
      error: `${where} ${first?.message ?? "are invalid"}${extra === undefined ? "" : ` (${extra})`}`,
    };
  }
}

function compile(schema: unknown): ValidateFunction | Error {
  try {
    const { $schema, ...rest } = closeObjects(schema) as Record<string, unknown>;
    const engine = typeof $schema === "string" && $schema.includes("2020-12") ? draft2020 : draft7;
    return engine.compile(rest);
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }
}

/**
 * Return a copy of the schema where every object node with `properties` and no explicit
 * `additionalProperties` gets `additionalProperties: false`. Nodes under allOf are left
 * open: closing each branch of an intersection would reject valid input.
 */
export function closeObjects(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(closeObjects);
  if (schema === null || typeof schema !== "object") return schema;
  const node = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    out[key] =
      key === "allOf" || key === "const" || key === "enum" || key === "default"
        ? value
        : closeObjects(value);
  }
  if (node["properties"] !== undefined && node["additionalProperties"] === undefined) {
    out["additionalProperties"] = false;
  }
  return out;
}
