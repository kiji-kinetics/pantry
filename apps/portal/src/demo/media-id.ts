export const DEMO_MEDIA_BASE = "/demo-media/";

export function demoMediaId(name: string): string {
  let id = "";
  for (let part = 0; part < 4; part += 1) {
    let hash = 0x811c9dc5 ^ part;
    for (let index = 0; index < name.length; index += 1)
      hash = Math.imul(hash ^ name.charCodeAt(index), 0x01000193);
    id += (hash >>> 0).toString(16).padStart(8, "0");
  }
  return `media_${id}`;
}
