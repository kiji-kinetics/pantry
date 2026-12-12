/**
 * Saves a file that the page made, such as a CSV list, through the browser's
 * download. The object URL ends a second later.
 */
export function downloadFile(
  name: string,
  content: string | Blob,
  mimeType = "application/json",
): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(URL.revokeObjectURL, 1000, url);
}
