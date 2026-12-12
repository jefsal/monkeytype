import { readdirSync, readFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// A modal component that nothing renders never shows: showModal(id) flips its
// state, but no <AnimatedModal> is mounted to react. Every file that renders
// an AnimatedModal must have its component rendered (or lazy-imported) from
// another file, normally components/modals/Modals.tsx. Its `id` is typed
// ModalId, so a missing ModalId is a type error already.

const srcRoot = resolve(__dirname, "../../../src/ts");

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return tsxFiles(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

const files = tsxFiles(srcRoot).map((path) => ({
  path,
  rel: relative(srcRoot, path),
  source: readFileSync(path, "utf8"),
}));

const modalFiles = files.filter(
  (f) =>
    /<AnimatedModal[\s>]/.test(f.source) &&
    f.path !== resolve(srcRoot, "components/common/AnimatedModal.tsx"),
);

function exportedComponents(source: string): string[] {
  const patterns = [
    /export\s+(?:default\s+)?(?:function|const)\s+([A-Z]\w*)/g,
    /export\s+default\s+([A-Z]\w*)\s*;/g,
    /export\s*\{([^}]*)\}/g,
  ];
  return patterns.flatMap((re) =>
    [...source.matchAll(re)].flatMap((m) =>
      (m[1] as string)
        .split(",")
        .map((s) => {
          // `Foo as default` keeps Foo
          const [local, alias] = s.trim().split(/\s+as\s+/);
          return alias === undefined || alias === "default"
            ? (local ?? "")
            : alias;
        })
        .filter((s) => /^[A-Z]\w*$/.test(s)),
    ),
  );
}

describe("modal registry", () => {
  it("finds modal files", () => {
    expect(modalFiles.length).toBeGreaterThan(10);
  });

  it.each(modalFiles.map((f) => [f.rel, f] as const))(
    "%s is rendered somewhere",
    (_rel, modal) => {
      const names = exportedComponents(modal.source);
      const moduleName = basename(modal.path, ".tsx");
      const others = files.filter((f) => f.path !== modal.path);
      const mounted = others.some(
        (f) =>
          names.some((name) => new RegExp(`<${name}[\\s/>]`).test(f.source)) ||
          new RegExp(`import\\(\\s*["'][^"']*/${moduleName}["']`).test(
            f.source,
          ),
      );
      expect(
        mounted,
        `${modal.rel} renders an <AnimatedModal> but none of its components (${names.join(", ")}) is rendered elsewhere: add it to components/modals/Modals.tsx`,
      ).toBe(true);
    },
  );
});
