import type { LibraryState } from "./library-view";

const TONE: Record<LibraryState, string> = {
  shipped: "",
  active: "tf-badge-published",
  disabled: "tf-badge-archived",
  draft: "tf-badge-draft",
  pending: "tf-badge-draft",
};

export default function StateBadge({ state, label }: { state: LibraryState; label: string }) {
  return <span className={`tf-badge ${TONE[state]}`}>{label}</span>;
}
