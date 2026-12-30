const PHYSICS_RESULT_DIRECTORY = "satyr-physics-results";

export async function releasePhysicsResultCache(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.getDirectory)
    return false;
  let directory: FileSystemDirectoryHandle;
  try {
    const root = await navigator.storage.getDirectory();
    directory = await root.getDirectoryHandle(PHYSICS_RESULT_DIRECTORY);
  } catch {
    return false;
  }
  const names: string[] = [];
  for await (const name of directory.keys()) names.push(name);
  for (const name of names)
    await directory.removeEntry(name).catch(discardRemovedEntry);
  return names.length > 0;
}

function discardRemovedEntry(): void {}
