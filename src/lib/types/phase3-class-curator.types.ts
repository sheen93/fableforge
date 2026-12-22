import type { MakerLevel, ProfileClass } from '@/lib/constants/classes';
import type { CreatorTier } from '@/lib/types/database.types';

export interface CuratorManagedProfileRow {
  authUserId: string | null;
  creatorId: string | null;
  email: string | null;
  handle: string | null;
  displayName: string;
  avatarUrl: string | null;
  isCurator: boolean;
  isClaimed: boolean;
  tier: CreatorTier;
  profileClass: ProfileClass;
  makerLevel: MakerLevel;
  makerBadgeActive: boolean;
  makerCriteriaExempt: boolean;
  studioBridgeEligible: boolean;
  curatorNotes: string | null;
  lastMakerActivityAt: string | null;
  seriesCount: number;
  createdAt: string;
}

export interface CuratorTelemetryToolRow {
  toolSlug: string;
  clicks: number;
}

export interface CuratorProfilesSnapshot {
  schema0003Applied: boolean;
  criteriaEnforced: boolean;
  totalAuthUsers: number;
  profiles: CuratorManagedProfileRow[];
}

export interface CuratorProfileUpdatePayload {
  creatorId?: string | null;
  authUserId?: string | null;
  email?: string | null;
  displayName?: string;
  profile_class?: ProfileClass;
  maker_level?: MakerLevel;
  maker_badge_active?: boolean;
  maker_criteria_exempt?: boolean;
  studio_bridge_eligible?: boolean;
  tier?: CreatorTier;
  curator_notes?: string | null;
}

export interface CuratorAlthingEligibilityPatchPayload {
  creatorId?: string | null;
  authUserId?: string | null;
  studio_bridge_eligible: boolean;
  curator_notes?: string | null;
}

export interface CuratorProfileUpdateResponse {
  ok: true;
  profile: CuratorManagedProfileRow;
}

export interface MakerPassportViewModel {
  isConfigured: boolean;
  isAuthenticated: boolean;
  isCurator: boolean;
  criteriaEnforced: boolean;
  userEmail: string | null;
  creatorHandle: string | null;
  creatorDisplayName: string | null;
  avatarUrl: string | null;
  profileClass: ProfileClass;
  makerLevel: MakerLevel;
  makerBadgeActive: boolean;
  makerCriteriaExempt: boolean;
  studioBridgeEligible: boolean;
  seriesCount: number;
}
