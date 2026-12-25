import type { ChallengeScope } from "@9thround/challenges";

/** What /api/join/<id> tells a visitor about a competition before they sign in. */
export interface JoinChallengeInfo {
  id: string;
  title: string;
  description: string | null;
  scope: ChallengeScope;
  measurementUnit: string;
  higherIsBetter: boolean;
  startsAt: string;
  endsAt: string;
  registrationEndAt: string;
  isOpen: boolean;
  minAge: number | null;
  maxAge: number | null;
  /** Branches the visitor may compete for. */
  branches: { id: string; name: string }[];
}
