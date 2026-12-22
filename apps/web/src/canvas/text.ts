/** Remove shape references like [n3], [n1, n2] or [n1][n2] from an AI answer. */
export function stripRefs(md: string): string {
  return md.replace(/[ \t]*\[[nag]\d+(?:\s*,\s*[nag]\d+)*\](?!\()/g, '');
}

/** A board name as a file name that works on every system. */
export function fileName(name: string, ext: string): string {
  const base = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 100)
    .trim();
  return `${base || 'board'}.${ext}`;
}

/** Save text as a file on the user's computer. */
export function downloadText(text: string, file: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
