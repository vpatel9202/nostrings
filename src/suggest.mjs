// Did-you-mean hints for typos in query keys and config keys.

// Edits between two strings, a swap of neighbours counting as one.
export function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// The known word a typo most likely meant, ignoring case, or null. One edit
// per three letters, at most two, so short keys like "is" do not suggest "id".
export function closest(key, known) {
  const k = key.toLowerCase();
  const [word, dist] = known.map((w) => [w, editDistance(k, w.toLowerCase())]).sort((a, b) => a[1] - b[1])[0] ?? [];
  return word !== undefined && dist <= Math.min(2, Math.floor(Math.max(key.length, word.length) / 3)) ? word : null;
}
