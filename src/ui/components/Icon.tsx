const PATHS = {
  expand: "M6 15l6-6 6 6",
  collapse: "M6 9l6 6 6-6",
  play: "M7 5v14l12-7z",
  stop: "M7 7h10v10H7z",
  undo: "M9 7 4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2",
  redo: "M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h2",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z",
  unlock: "M7 11V8a5 5 0 0 1 9.6-2M6 11h12v9H6z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  close: "M6 6l12 12M18 6 6 18",
  mic: "M12 4a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V7a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v3",
  edit: "M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4",
  list: "M5 7h14M5 12h14M5 17h9",
  note: "M6 4h9l3 3v13H6zM9 10h6M9 14h6M9 17h4",
  upload: "M12 15V4M7 9l5-5 5 5M5 15v5h14v-5",
  music: "M9 17V6l11-2v11M9 17a3 2 0 1 1-6 0 3 2 0 1 1 6 0zM20 15a3 2 0 1 1-6 0 3 2 0 1 1 6 0z",
  source:
    "M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1",
} as const;

export type IconName = keyof typeof PATHS;

/** Decorative: the control carrying it supplies the accessible name. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill={name === "play" || name === "stop" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={name === "more" ? 3.2 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
