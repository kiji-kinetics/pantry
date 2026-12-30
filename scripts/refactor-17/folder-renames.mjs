export const FOLDER_RENAMES = [
  {
    from: "services/platform",
    to: "workers/platform",
    decided: "2026-11-23",
    edits: [
      {
        file: "scripts/lib/source-roots.mjs",
        why: "the lints that walk the product source read the new root folder",
        find: 'export const SOURCE_ROOTS = [\n  "apps",\n  "areas",\n  "foundation",\n  "packages",\n  "services",\n  "surfaces",\n];',
        replace:
          'export const SOURCE_ROOTS = [\n  "apps",\n  "areas",\n  "foundation",\n  "packages",\n  "services",\n  "surfaces",\n  "workers",\n];',
      },
      {
        file: ".jscpd.json",
        why: "the clone scan reads the new root folder",
        find: '"path": [\n    "apps",\n    "areas",\n    "foundation",\n    "packages",\n    "services",\n    "surfaces",\n    "crates"\n  ]',
        replace:
          '"path": [\n    "apps",\n    "areas",\n    "foundation",\n    "packages",\n    "services",\n    "surfaces",\n    "workers",\n    "crates"\n  ]',
      },
    ],
  },
];

export function inFolder(path, folder) {
  return path === folder || path.startsWith(`${folder}/`);
}

export function formerPath(path) {
  for (const { from, to } of FOLDER_RENAMES) {
    if (inFolder(path, to)) return from + path.slice(to.length);
  }
  return path;
}

export function renamedPath(path) {
  for (const { from, to } of FOLDER_RENAMES) {
    if (inFolder(path, from)) return to + path.slice(from.length);
  }
  return path;
}
