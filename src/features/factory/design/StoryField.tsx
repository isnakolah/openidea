/** The sentence of a feature, typed in its place. */
import { useEffect, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import { storyOf, type Feature } from "./features";
import { tellStory } from "./state";
import styles from "./Design.module.css";

/** Enter and leaving the field save the sentence, Escape leaves it as it was, and an empty one removes it. */
export function StoryField({
  feature,
  autoFocus,
  onEnd,
}: {
  feature: Feature;
  autoFocus?: boolean;
  /** `true`: the keyboard was still in the field. */
  onEnd?: (toButton: boolean) => void;
}) {
  const tx = useTx();
  const before = storyOf(feature) ?? "";
  const [text, setText] = useState(before);
  const field = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useEffect(() => {
    if (!autoFocus) return;
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, [autoFocus]);
  const end = async (save: boolean, toButton: boolean) => {
    if (done.current) return;
    done.current = true;
    if (!save) setText(before);
    // What the host refuses stays in the field.
    if (!save || (await tellStory(feature, text))) onEnd?.(toButton);
    done.current = false;
  };
  const title = feature.group?.title ?? "";
  return (
    <textarea
      ref={field}
      rows={2}
      className={styles.storyField}
      aria-label={tx`Story of ${title}`}
      placeholder={tx("As a guest, I want…, so that…")}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => void end(true, false)}
      onKeyDown={(e) => {
        // Enter and Escape are the input method's while a word is composed.
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          // It is one sentence: there is no second line to go to.
          if (!e.shiftKey) void end(true, true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          void end(false, true);
        }
      }}
    />
  );
}
