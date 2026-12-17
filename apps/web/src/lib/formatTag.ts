const SPECIAL_TAG_LABELS: Record<string, string> = {
  "sci-fi": "Sci-Fi",
  "slice-of-life": "Slice of Life",
  "slice of life": "Slice of Life",
  "martial-arts": "Martial Arts",
  "school-life": "School Life",
  "dark-fantasy": "Dark Fantasy",
  "post-apocalyptic": "Post-Apocalyptic",
  "time-travel": "Time Travel",
  "video-games": "Video Games",
  "crazy-mc": "Crazy MC",
  "op-mc": "OP MC",
  "smart-mc": "Smart MC",
  "bl": "BL",
  "gl": "GL",
  "4-koma": "4-Koma",
};

const LOWERCASE_WORDS = new Set(["of", "in", "the", "and", "to", "a", "an", "for", "on"]);

export function formatTagLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (SPECIAL_TAG_LABELS[lower]) {
    return SPECIAL_TAG_LABELS[lower];
  }
  const parts = lower.split(/[-_\s]+/).filter(Boolean);
  return parts
    .map((word, idx) => {
      if (idx > 0 && LOWERCASE_WORDS.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}
