/** What a card says of a member (`steps/words.rs`), for `SENTENCES` in `shared/hostSentences.ts`. */
import type { Rule } from "../shared/hostSentences";

export const HOST_DOING: readonly Rule[] = [
  ["factory.host.doing.readsFile", "Reads {file}"],
  ["factory.host.doing.readsFiles", "Reads {n} <file|files>"],
  ["factory.host.doing.edits", "Edits {file}"],
  ["factory.host.doing.runs", "Runs {command}"],
  ["factory.host.doing.tests", "Runs the tests"],
  ["factory.host.doing.checks", "Checks the criteria"],
  ["factory.host.doing.builds", "Builds the project"],
  ["factory.host.doing.opens", "Opens {address}"],
  ["factory.host.doing.sorts", "Sorts the changes"],
  ["factory.host.doing.reviews", "Reviews {file}"],
  ["factory.host.doing.plans", "Writes the plan"],
  ["factory.host.doing.asks", "Asks you"],
  ["factory.host.doing.handsOver", "Hands over"],
  ["factory.host.doing.looks", "Looks around"],
];
