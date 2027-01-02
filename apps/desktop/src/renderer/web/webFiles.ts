// Files in the workshop on the website: handed to the visitor as a download, and picked by the visitor to be read in the
// page. Nothing is sent anywhere.

/** Hand the visitor a file. */
export function downloadFile(data: string | Uint8Array, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Ask for files: one with an ending in `accept`, or a whole folder. Null when the visitor backs out. */
export function pickFiles(want: { accept: string } | { folder: true }): Promise<File[] | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if ('folder' in want) { input.multiple = true; input.webkitdirectory = true; } else input.accept = want.accept;
    let done = false;
    const finish = (files: File[] | null) => { if (done) return; done = true; input.remove(); resolve(files); };
    input.addEventListener('change', () => finish(input.files ? Array.from(input.files) : null));
    input.addEventListener('cancel', () => finish(null));
    input.style.display = 'none';
    document.body.append(input);
    input.click();
  });
}
