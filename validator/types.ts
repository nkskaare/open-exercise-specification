// The shape of valid files. The JSON Schemas in schemas/ decide; keep these in step with them.

export interface Vocabulary {
  dimensions: Record<string, {
    adds_up: boolean;
    /** Accepted input units. stored = value * factor + offset. The first is the stored one. */
    units?: Record<string, { factor: number; offset?: number }>;
    /** Whether negative values are allowed. Default false. */
    signed?: boolean;
    /** What each whole number means, from 1. No other values are allowed. */
    steps?: string[];
    /** False when values are names, not numbers. Default true. */
    numeric?: boolean;
  }>;
  body_parts: Record<string, string[]>;
}

export type Effort = 1 | 2 | 3 | 4 | 5;
export type Side = "left" | "right" | "both";
export type Direction = "higher" | "lower" | "neutral";

export interface FieldObject {
  dimension: string;
  /** Required for level. */
  scale?: string;
  /** Required for label. */
  values?: string[];
  show_as?: string;
}
export type Field = string | FieldObject;

export interface Scale {
  description?: string;
  /** Easiest to hardest. */
  levels: string[];
  roughly?: { scale: string; map: Record<string, [string, string]> };
}

export interface Exercise {
  description?: string;
  link?: string;
  say?: { words?: string[]; in?: string[] };
  family?: string;
  fields: Record<string, Field>;
  trains?: { primary: string[]; secondary?: string[] };
}

export interface Pack {
  pack: string;
  version: string;
  description?: string;
  scales?: Record<string, Scale>;
  exercises?: Record<string, Exercise>;
}

/** A number, a label, a level of the default scale, or a level of a stated scale. */
export type Value = number | string | { scale: string; level: string };

/** Field values by name. Three are reserved: `side` holds a Side, `rest` the seconds of rest after the set, and `end` when it was finished. */
export type PerformedSet = Record<string, Value>;

export interface ExerciseEntry {
  exercise: string;
  heard?: string;
  tags?: string[];
  notes?: string;
  sets: PerformedSet[];
}
export interface GroupEntry { group: Entry[] }
export type Entry = ExerciseEntry | GroupEntry;

export interface Sensor {
  dimension: string;
  source?: string;
  file?: string;
  average?: number;
  max?: number;
}

export interface Session {
  id: string;
  /** Date and time with a UTC offset, or only a date. */
  start: string;
  /** Seconds. */
  duration?: number;
  /** The planned session this was, as plan/session. */
  planned?: string;
  sport?: string;
  place?: string;
  /** 1 active rest, 2 easy, 3 medium, 4 hard, 5 max. */
  effort?: Effort;
  notes?: string;
  sensors?: Sensor[];
  entries?: Entry[];
}

export interface Measurement { at: string; dimension: string; value: number; source?: string }

export interface Log {
  version: string;
  packs?: string[];
  aliases?: Record<string, string>;
  measurements?: Measurement[];
  sessions?: Session[];
}

/** A target. At least one of from and to is there. */
export interface Range<T> {
  from?: T;
  to?: T;
  /** Only for levels, when not the field's default scale. */
  scale?: string;
}

/** As PerformedSet, but any number or level may be a range, and there is no `end`. */
export type PlannedSet = Record<string, Value | Range<number | string>>;

export interface PlanExerciseEntry {
  exercise: string;
  tags?: string[];
  notes?: string;
  sets: PlannedSet[];
}
export interface PlanGroupEntry { group: PlanEntry[] }
export type PlanEntry = PlanExerciseEntry | PlanGroupEntry;

export type Weekday = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday";

export interface PlanSession {
  id: string;
  /** Day 1 is the first day of the plan. */
  days?: number[];
  /** Repeat `days` after this many days. */
  every?: number;
  /** Every week on these. Instead of days. */
  weekdays?: Weekday[];
  /** Dates to skip, one by one or as ranges. Only for a session that repeats. */
  except?: (string | { from: string; to: string })[];
  /** A fixed date, such as a race. Instead of days or weekdays. */
  date?: string;
  sport?: string;
  place?: string;
  /** Seconds. */
  duration?: number | Range<number>;
  /** How hard it should feel overall. */
  effort?: Effort;
  notes?: string;
  entries?: PlanEntry[];
}

interface GoalBase {
  id: string;
  description?: string;
  /** Reach it by the end of this day. Day 1 is the first day of the plan. */
  day?: number;
  /** A fixed date, such as a race. Instead of day. */
  date?: string;
}
/** Reached when one logged set, or one measurement, meets the whole target. */
export type Goal = GoalBase & (
  | { exercise: string; target: PlannedSet; dimension?: undefined }
  | { dimension: string; target: number | Range<number>; exercise?: undefined }
);

interface PlanBase {
  plan: string;
  version: string;
  description?: string;
  packs: string[];
  /** The date of day 1. */
  start?: string;
  /** The last day, as a day number or a date. */
  end?: number | string;
  goals?: Goal[];
}
export type Plan = PlanBase & (
  | { sessions: PlanSession[]; blocks?: undefined }
  /** IDs of the plans this one is made of, in order. */
  | { blocks: string[]; sessions?: undefined }
);

export interface Metric {
  exercise: string;
  weights: Record<string, number | Direction>;
  better?: Direction;
}

export interface Analytics {
  version: string;
  points?: Record<string, Record<string, number>>;
  /** Share of body weight lifted, above 0 and up to 1, by exercise. */
  bodyweight?: Record<string, number>;
  metrics?: Record<string, Metric>;
  same_exercise?: string[][];
}
