/** What the Changes view shows on the lines beside the difference itself. */
import { create } from "zustand";

interface ChangesViewState {
  comments: boolean;
  coverage: boolean;
}

export const useChangesView = create<ChangesViewState>(() => ({ comments: true, coverage: false }));

export const toggleComments = () => useChangesView.setState((s) => ({ comments: !s.comments }));
export const toggleCoverage = () => useChangesView.setState((s) => ({ coverage: !s.coverage }));
