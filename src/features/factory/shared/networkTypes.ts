/** What the factory knows of its repositories and how they are connected. */
import type { FactoryAction, NetworkNow } from "@/platform/ipc";

export type {
  CodePlace,
  ConnectionAnswer,
  ConnectionEvidence,
  ConnectionKind,
  GoodToKnow,
  KnownBy,
  LinkMark,
  NamedRepository,
  Network,
  NetworkChange,
  NetworkNow,
  NetworkRepository,
  Owner,
  Provided,
  ReadState,
  ReadingEstimate,
  ReadingRun,
  RepositoryLink,
  Shown,
  Whereabouts,
} from "@/platform/ipc";

export type WithNetwork = { network?: NetworkNow };

export type NetworkAction = Extract<
  FactoryAction,
  {
    type:
      | "readRepositories"
      | "stopReading"
      | "goOnReading"
      | "correctRepository"
      | "correctConnection"
      | "leaveOut"
      | "takeIn"
      | "addKnowledge"
      | "takeOutKnowledge"
      | "knowledgeSeen"
      | "undoKnowledge"
      | "noticeAnswered";
  }
>;
