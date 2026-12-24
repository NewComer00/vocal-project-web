// Pure note post-processing helpers for GAME extraction.

// Sort raw GAME notes, make them non-overlapping, clamp offsets to the audio
// duration, and drop only notes that become empty after clamping.
export function filterGameNotes(rawNotes, duration) {
  const sorted = (rawNotes || [])
    .slice()
    .sort((a, b) => a.onset - b.onset || a.offset - b.offset || a.pitch - b.pitch);
  const notes = [];
  let lastTime = 0;
  for (const note of sorted) {
    const onset = Math.max(note.onset, lastTime);
    const offset = Math.min(duration, Math.max(note.offset, onset));
    if (offset <= onset) continue;
    notes.push({ onset, offset, pitch: note.pitch });
    lastTime = offset;
  }
  return notes;
}
