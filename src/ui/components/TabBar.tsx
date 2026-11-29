import { TABS, type Tab } from "../state/workspace.ts";

const TAB_LABEL: Record<Tab, string> = {
  lyrics: "Lyrics",
  sources: "Sources",
  sounds: "Sounds",
  mix: "Mix",
  sing: "Sing",
};

export function TabBar({
  selected,
  onNavigate,
}: {
  selected: Tab;
  onNavigate: (tab: Tab) => void;
}) {
  return (
    <div className="tabs" role="tablist" aria-label="Workspace sections">
      {TABS.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          id={`tab-${tab}`}
          aria-controls={`panel-${tab}`}
          aria-selected={selected === tab}
          onClick={() => onNavigate(tab)}
        >
          {TAB_LABEL[tab]}
        </button>
      ))}
    </div>
  );
}
